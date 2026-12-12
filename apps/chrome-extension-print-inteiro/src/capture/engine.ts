// Motor da captura de página inteira (opção A: rolar a página e costurar as capturas da
// área visível). Roda no service worker (captura avulsa) e na página da extensão (lote).
//
//   1. injeta content.js (chrome.scripting.executeScript) na aba;
//   2. prepare: esconde barras de rolagem, solta sticky, fecha cookies (se pedido);
//   3. preload: rola até o fim para carregar imagens preguiçosas e volta ao topo;
//   4. plan: blocos de uma tela (com colunas, se a página for mais larga que a janela);
//   5. para cada bloco: rola, espera pintar, captura (chrome.tabs.captureVisibleTab, na
//      fila de no máximo 2 por segundo) e desenha nas partes da imagem final;
//   6. partes prontas viram PNG e saem da memória; a miniatura sai da primeira parte;
//   7. finish: devolve a página como estava.
//
// Páginas em que extensões não podem rodar script (páginas do Chrome, a Chrome Web
// Store, o leitor de PDF) ficam só com a parte visível, com um aviso.

import type { FailReason, PartInfo } from '../shared/types';
import { errText, sleep } from '../shared/util';
import { closableSpans, partHeights, partSpans, spansTouching, toDevice, type PartSpan } from './stitch';
import { CaptureQueue, retryDelay } from './throttle';

export const MAX_BLOCKS = 250;
export const PRELOAD_MS = 8000;

export class CaptureError extends Error {
  constructor(
    public reason: FailReason,
    public detail = '',
  ) {
    super(detail ? `${reason}: ${detail}` : reason);
  }
}

export interface Draw {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
}

interface PrepareResult {
  url: string;
  title: string;
  contentType: string;
  vw: number;
  vh: number;
  dpr: number;
  mode: 'window' | 'element';
  cookie: string;
  notes: string[];
}

interface PlanResult {
  width: number;
  height: number;
  rows: number;
  cols: number;
  blocks: Array<{ row: number; col: number; x: number; y: number; top: number }>;
  truncated: boolean;
  truncatedWidth: boolean;
}

interface StepResult {
  draws: Draw[];
  scrollX: number;
  scrollY: number;
  hidden: boolean;
}

export interface PageInfo {
  url: string;
  title: string;
  contentType: string;
  status: number;
  hasPassword: boolean;
  readyState: string;
  hidden: boolean;
}

export type EnginePhase = 'prepare' | 'preload' | 'capture' | 'save';

export interface EngineOptions {
  tabId: number;
  windowId: number;
  hideFixed: boolean;
  closeCookies: boolean;
  queue: CaptureQueue;
  maxBlocks?: number;
  preloadMs?: number;
  collectLinks?: boolean;
  signal?: { aborted: boolean };
  onProgress?(done: number, total: number, phase: EnginePhase): void;
  /** A página avisou que está escondida (janela coberta ou minimizada): resolve quando der para seguir. */
  onHidden?(): Promise<void>;
  /**
   * A aba capturada ainda é a ativa da janela? (captureVisibleTab fotografa a aba ativa;
   * se o usuário trocou de aba no meio, a imagem é descartada e o bloco é refeito.)
   */
  stillActive?(): Promise<boolean>;
  savePart(index: number, blob: Blob, w: number, h: number): Promise<void>;
  saveThumb(blob: Blob): Promise<void>;
}

export interface EngineResult {
  url: string;
  title: string;
  parts: PartInfo[];
  /** Largura da imagem em px de CSS e px do dispositivo por px de CSS. */
  cssWidth: number;
  scale: number;
  /** Altura total em px do dispositivo. */
  height: number;
  truncated: boolean;
  notes: string[];
  links?: Array<{ href: string; text: string }>;
}

export async function injectPageScript(tabId: number): Promise<void> {
  await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
}

/** Chama um método de window.__printInteiro na aba (o erro da página volta como Error). */
export async function callPage<T>(tabId: number, method: 'info' | 'prepare' | 'preload' | 'plan' | 'step' | 'finish' | 'links', args: unknown[] = []): Promise<T> {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: async (m: string, a: unknown[]) => {
      try {
        const api = (window as unknown as { __printInteiro?: Record<string, (...x: unknown[]) => unknown> }).__printInteiro;
        if (!api) return { ok: false, error: 'sem-script' };
        return { ok: true, value: await api[m](...a) };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
    },
    args: [method, args],
  });
  const r = results[0]?.result as { ok: boolean; value?: T; error?: string } | undefined;
  if (!r) throw new Error('sem-resultado');
  if (!r.ok) throw new Error(r.error || 'erro-na-pagina');
  return r.value as T;
}

/** Motivo de falha a partir da mensagem de erro do chrome.scripting. */
export function scriptFailReason(message: string): FailReason {
  if (/error page|chrome-error/i.test(message)) return 'blocked';
  if (/No tab with id|No window with id|tab was closed/i.test(message)) return 'closed';
  if (/Cannot access|cannot be scripted|Missing host permission|must request permission|permission to access/i.test(message)) return 'no-access';
  return 'capture';
}

/** Página em que extensões não rodam script: só dá para capturar a parte visível. */
export function isRestrictedError(message: string): boolean {
  return /Cannot access a chrome|chrome:\/\/|chrome-extension:\/\/|extensions gallery cannot be scripted|Cannot access contents of the page|devtools:\/\//i.test(message);
}

/** Captura a área visível, na fila, tentando de novo nos erros passageiros. */
export async function captureVisible(queue: CaptureQueue, windowId: number): Promise<ImageBitmap> {
  let last = '';
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const dataUrl = await queue.run(() => chrome.tabs.captureVisibleTab(windowId, { format: 'png' }));
      const blob = await (await fetch(dataUrl)).blob();
      return await createImageBitmap(blob);
    } catch (e) {
      last = errText(e);
      if (/'<all_urls>' or 'activeTab'|activeTab|all_urls/i.test(last)) throw new CaptureError('no-access', last);
      const d = retryDelay(last);
      if (!d) break;
      await sleep(d);
    }
  }
  throw new CaptureError('capture', last);
}

/**
 * Miniatura JPEG de 360 × 450 (topo da página, largura inteira) para a grade e o
 * histórico. Página curta: completa com branco embaixo, para o cartão (sempre 4:5) não
 * recortar as laterais.
 */
export function thumbFrom(c: OffscreenCanvas): Promise<Blob> {
  const tw = 360;
  const th = 450;
  const scale = tw / c.width;
  const used = Math.max(1, Math.min(th, Math.round(c.height * scale)));
  const t = new OffscreenCanvas(tw, th);
  const ctx = t.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, tw, th);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(c, 0, 0, c.width, used / scale, 0, 0, tw, used);
  return t.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
}

/** Só a parte visível (páginas onde a extensão não pode rodar script). */
async function captureVisibleOnly(o: EngineOptions, notes: string[]): Promise<EngineResult> {
  o.onProgress?.(0, 1, 'capture');
  const bmp = await captureVisible(o.queue, o.windowId);
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  c.getContext('2d')!.drawImage(bmp, 0, 0);
  bmp.close();
  o.onProgress?.(1, 1, 'save');
  await o.saveThumb(await thumbFrom(c));
  const blob = await c.convertToBlob({ type: 'image/png' });
  await o.savePart(0, blob, c.width, c.height);
  const s = (globalThis as { devicePixelRatio?: number }).devicePixelRatio || 1;
  return { url: '', title: '', parts: [{ w: c.width, h: c.height }], cssWidth: Math.round(c.width / s), scale: s, height: c.height, truncated: false, notes };
}

export async function captureTab(o: EngineOptions): Promise<EngineResult> {
  const notes: string[] = [];
  const maxBlocks = o.maxBlocks ?? MAX_BLOCKS;
  o.onProgress?.(0, 1, 'prepare');
  try {
    await injectPageScript(o.tabId);
  } catch (e) {
    const msg = errText(e);
    if (isRestrictedError(msg)) return captureVisibleOnly(o, [...notes, 'so-visivel']);
    throw new CaptureError(scriptFailReason(msg), msg);
  }
  let prepared: PrepareResult;
  try {
    prepared = await callPage<PrepareResult>(o.tabId, 'prepare', [{ hideFixed: o.hideFixed, closeCookies: o.closeCookies }]);
  } catch (e) {
    const msg = errText(e);
    throw new CaptureError(scriptFailReason(msg), msg);
  }
  if (prepared.contentType === 'application/pdf') {
    await callPage(o.tabId, 'finish').catch(() => undefined);
    return { ...(await captureVisibleOnly(o, ['pdf-so-visivel'])), url: prepared.url, title: prepared.title };
  }
  notes.push(...prepared.notes);
  if (prepared.cookie) notes.push(`cookie:${prepared.cookie}`);

  const canvases = new Map<number, OffscreenCanvas>();
  const closed = new Set<number>();
  let pendingEncode: Promise<void> = Promise.resolve();
  let thumbMade = false;
  let spans: PartSpan[] = [];
  let W = 0;
  let H = 0;
  let s = 1;
  let plan: PlanResult | null = null;

  const canvasFor = (span: PartSpan): OffscreenCanvas => {
    let c = canvases.get(span.index);
    if (!c) {
      c = new OffscreenCanvas(W, span.h);
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, span.h);
      canvases.set(span.index, c);
    }
    return c;
  };

  /** Fecha a parte: vira PNG, é salva e sai da memória (no máximo uma codificando por vez). */
  const closePart = async (span: PartSpan) => {
    if (closed.has(span.index)) return;
    const c = canvasFor(span);
    closed.add(span.index);
    canvases.delete(span.index);
    if (!thumbMade) {
      thumbMade = true;
      const thumb = await thumbFrom(c);
      await o.saveThumb(thumb);
    }
    await pendingEncode;
    const w = c.width;
    const h = c.height;
    pendingEncode = c
      .convertToBlob({ type: 'image/png' })
      .then((blob) => o.savePart(span.index, blob, w, h))
      .then(() => {
        c.width = 1;
        c.height = 1;
      });
    // quem espera é o próximo closePart ou o fim; isto só evita o aviso de rejeição solta
    pendingEncode.catch(() => undefined);
  };

  try {
    o.onProgress?.(0, 1, 'preload');
    await callPage<number>(o.tabId, 'preload', [o.preloadMs ?? PRELOAD_MS, maxBlocks * prepared.vh]);
    plan = await callPage<PlanResult>(o.tabId, 'plan', [maxBlocks]);
    if (plan.truncated) notes.push('cortada-altura');
    if (plan.truncatedWidth) notes.push('cortada-largura');
    const n = plan.blocks.length;
    for (let i = 0; i < n; i++) {
      if (o.signal?.aborted) throw new CaptureError('cancelled');
      let st = await callPage<StepResult>(o.tabId, 'step', [i]);
      let bmp: ImageBitmap | null = null;
      for (let attempt = 0; !bmp; attempt++) {
        if (st.hidden && o.onHidden) {
          await o.onHidden();
          st = await callPage<StepResult>(o.tabId, 'step', [i]);
        }
        const shot = await captureVisible(o.queue, o.windowId);
        if (!o.stillActive || (await o.stillActive())) {
          bmp = shot;
          break;
        }
        // trocou de aba entre o passo e a foto: descarta e espera voltar
        shot.close();
        if (attempt >= 20 || !o.onHidden) throw new CaptureError('capture', 'aba-trocada');
        st = { ...st, hidden: true };
      }
      if (i === 0) {
        s = bmp.width / prepared.vw;
        if (!Number.isFinite(s) || s <= 0) throw new CaptureError('capture', 'escala');
        W = Math.max(1, Math.round(plan.width * s));
        H = Math.max(1, Math.round(plan.height * s));
        spans = partSpans(partHeights(W, H));
      }
      for (const d of st.draws) {
        const r = toDevice(d, s);
        const sw = Math.min(r.sw, bmp.width - r.sx);
        const sh = Math.min(r.sh, bmp.height - r.sy);
        if (sw <= 0 || sh <= 0) continue;
        for (const span of spansTouching(spans, r.dy, sh)) {
          if (closed.has(span.index)) continue;
          canvasFor(span).getContext('2d')!.drawImage(bmp, r.sx, r.sy, sw, sh, r.dx, r.dy - span.top, sw, sh);
        }
      }
      bmp.close();
      // partes que nenhum bloco futuro vai tocar já podem virar PNG
      let futureTop = Infinity;
      for (let j = i + 1; j < n; j++) futureTop = Math.min(futureTop, plan.blocks[j].top * s);
      for (const span of closableSpans(spans, futureTop, prepared.vh * s)) if (!closed.has(span.index)) await closePart(span);
      o.onProgress?.(i + 1, n, 'capture');
    }
    o.onProgress?.(n, n, 'save');
    for (const span of spans) if (!closed.has(span.index)) await closePart(span);
    await pendingEncode;
  } catch (e) {
    for (const c of canvases.values()) {
      c.width = 1;
      c.height = 1;
    }
    canvases.clear();
    if (e instanceof CaptureError) throw e;
    const msg = errText(e);
    throw new CaptureError(scriptFailReason(msg), msg);
  } finally {
    await callPage(o.tabId, 'finish').catch(() => undefined);
  }

  let links: EngineResult['links'];
  if (o.collectLinks) links = await callPage<Array<{ href: string; text: string }>>(o.tabId, 'links', [5000]).catch(() => undefined);
  return {
    url: prepared.url,
    title: prepared.title,
    parts: spans.map((sp) => ({ w: W, h: sp.h })),
    cssWidth: plan!.width,
    scale: s,
    height: H,
    truncated: plan!.truncated || plan!.truncatedWidth,
    notes,
    links,
  };
}

/** Informações da página aberta (código HTTP, tipo, campo de senha), sem mexer nela. */
export async function pageInfo(tabId: number): Promise<PageInfo> {
  await injectPageScript(tabId);
  return callPage<PageInfo>(tabId, 'info');
}
