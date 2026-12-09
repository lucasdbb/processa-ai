// Janela de captura do modo site, e a arrumação no fim.
//
// Modo "own-tab" (A1, padrão): a aba onde o usuário clicou no ícone tem o activeTab
// (https://developer.chrome.com/docs/extensions/develop/concepts/activeTab), que vale
// enquanto ela navega no mesmo site. Ela vai para uma janela própria
// (chrome.windows.create com tabId), percorre as páginas escolhidas e, no fim, volta ao
// endereço de antes e para a mesma janela e posição. Nenhuma permissão extra de captura.
//
// Modo "new-tab" (A2): aba nova numa janela própria, com a permissão opcional
// <all_urls> pedida na hora (com explicação) e devolvida no fim do lote. Usado com
// subdomínios ou quando a aba de origem não existe mais.
//
// Largura: tenta ajustar o tamanho da janela; se o sistema não deixar (tela pequena,
// gerenciador de janelas), usa o zoom só daquela aba (chrome.tabs.setZoom com escopo
// "per-tab", que vale só para a aba e volta ao normal a cada navegação; por isso é
// reaplicado em cada página).
//
// O contexto fica em chrome.storage.session: se a página da extensão fechar no meio do
// lote, o service worker arruma tudo (chrome.tabs.onRemoved).

import type { CaptureContext } from '../shared/types';
import { clamp, sleep } from '../shared/util';

const ctxKey = (batchId: string) => `ctx:${batchId}`;

export async function saveContext(ctx: CaptureContext): Promise<void> {
  await chrome.storage.session.set({ [ctxKey(ctx.batchId)]: ctx });
}

export async function loadContext(batchId: string): Promise<CaptureContext | undefined> {
  const r = await chrome.storage.session.get(ctxKey(batchId));
  return r[ctxKey(batchId)] as CaptureContext | undefined;
}

export async function allContexts(): Promise<CaptureContext[]> {
  const all = await chrome.storage.session.get(null);
  return Object.entries(all)
    .filter(([k]) => k.startsWith('ctx:'))
    .map(([, v]) => v as CaptureContext);
}

export async function dropContext(batchId: string): Promise<void> {
  await chrome.storage.session.remove(ctxKey(batchId));
}

/** Tamanho inicial da janela: largura pedida + bordas, sem passar da tela. */
export function initialBounds(cssWidth: number, screen: { availWidth: number; availHeight: number; availLeft?: number; availTop?: number }) {
  const width = Math.min(cssWidth + 16, screen.availWidth);
  const height = Math.min(Math.max(700, Math.round(screen.availHeight * 0.92)), screen.availHeight);
  const left = (screen.availLeft ?? 0) + Math.max(0, screen.availWidth - width);
  const top = (screen.availTop ?? 0) + Math.max(0, Math.round((screen.availHeight - height) / 2));
  return { width, height, left, top };
}

export interface OpenOptions {
  batchId: string;
  mode: 'own-tab' | 'new-tab';
  cssWidth: number;
  sourceTabId?: number;
  appTabId?: number;
  removeAllUrls?: boolean;
  screen: { availWidth: number; availHeight: number; availLeft?: number; availTop?: number };
}

/**
 * Cria a janela popup. A posição calculada pela tela da página pode não valer para o
 * sistema (vários monitores, tela virtual): o Chrome recusa janelas mais de 50% fora da
 * área visível. Então tenta com posição e tamanho, depois só com o tamanho, depois sem nada.
 */
async function createPopup(base: chrome.windows.CreateData, b: { width: number; height: number; left: number; top: number }): Promise<chrome.windows.Window> {
  const tries: chrome.windows.CreateData[] = [
    { ...base, ...b },
    { ...base, width: b.width, height: b.height },
    { ...base },
  ];
  let last: unknown;
  for (const data of tries) {
    try {
      const w = await chrome.windows.create(data);
      if (w) return w;
    } catch (e) {
      last = e;
    }
  }
  throw last instanceof Error ? last : new Error(String(last ?? 'janela'));
}

/** Abre a janela de captura e devolve o contexto (já salvo). */
export async function openCaptureWindow(o: OpenOptions): Promise<CaptureContext> {
  const b = initialBounds(o.cssWidth, o.screen);
  if (o.mode === 'own-tab') {
    const tab = await chrome.tabs.get(o.sourceTabId!);
    const ctx: CaptureContext = {
      batchId: o.batchId,
      mode: 'own-tab',
      tabId: tab.id!,
      windowId: -1,
      origWindowId: tab.windowId,
      origIndex: tab.index,
      origUrl: tab.url,
      origPinned: tab.pinned,
      origGroupId: typeof tab.groupId === 'number' && tab.groupId >= 0 ? tab.groupId : undefined,
      removeAllUrls: o.removeAllUrls,
      appTabId: o.appTabId,
    };
    try {
      const z = await chrome.tabs.getZoomSettings(tab.id!);
      ctx.origZoomScope = z.scope;
    } catch {
      // segue sem guardar o zoom
    }
    // salva antes de mexer: se algo der errado no meio, a arrumação sabe de onde a aba veio
    await saveContext(ctx);
    if (tab.pinned) await chrome.tabs.update(tab.id!, { pinned: false });
    try {
      const win = await createPopup({ tabId: tab.id!, type: 'popup', focused: true }, b);
      ctx.windowId = win.id!;
    } catch (e) {
      // nada mudou na aba (além de desafixar): desfaz e avisa
      if (tab.pinned) await chrome.tabs.update(tab.id!, { pinned: true }).catch(() => undefined);
      await dropContext(o.batchId);
      throw e;
    }
    await saveContext(ctx);
    return ctx;
  }
  const win = await createPopup({ url: 'about:blank', type: 'popup', focused: true }, b);
  const tabId = win.tabs?.[0]?.id ?? (await chrome.tabs.query({ windowId: win.id! }))[0].id!;
  const ctx: CaptureContext = { batchId: o.batchId, mode: 'new-tab', tabId, windowId: win.id!, removeAllUrls: o.removeAllUrls, appTabId: o.appTabId };
  await saveContext(ctx);
  return ctx;
}

/** Espera a aba terminar de carregar a navegação que começa agora. */
export function waitForLoad(tabId: number, timeoutMs: number): { done: Promise<'complete' | 'timeout' | 'closed'>; cancel(): void } {
  let finish: (r: 'complete' | 'timeout' | 'closed') => void = () => undefined;
  const done = new Promise<'complete' | 'timeout' | 'closed'>((resolve) => {
    let sawLoading = false;
    const onUpdated = (id: number, info: chrome.tabs.OnUpdatedInfo) => {
      if (id !== tabId) return;
      if (info.status === 'loading') sawLoading = true;
      else if (info.status === 'complete' && sawLoading) finish('complete');
    };
    const onRemoved = (id: number) => {
      if (id === tabId) finish('closed');
    };
    const timer = setTimeout(() => finish('timeout'), timeoutMs);
    finish = (r) => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(onRemoved);
      resolve(r);
    };
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);
  });
  return { done, cancel: () => finish('timeout') };
}

/** Navega e espera carregar. */
export async function navigate(tabId: number, url: string, timeoutMs: number): Promise<'complete' | 'timeout' | 'closed'> {
  const w = waitForLoad(tabId, timeoutMs);
  try {
    await chrome.tabs.update(tabId, { url });
  } catch {
    w.cancel();
    return 'closed';
  }
  return w.done;
}

/** Largura e altura da área visível da aba, em px de CSS. */
export async function measure(tabId: number): Promise<{ vw: number; vh: number; dpr: number }> {
  const [r] = await chrome.scripting.executeScript({ target: { tabId }, func: () => ({ vw: window.innerWidth, vh: window.innerHeight, dpr: window.devicePixelRatio }) });
  return r.result as { vw: number; vh: number; dpr: number };
}

/**
 * Deixa a área visível da aba com `target` px de CSS de largura: primeiro tenta o
 * tamanho da janela (uma vez por lote), depois o zoom só da aba. Devolve a largura obtida.
 */
export async function fitWidth(ctx: CaptureContext, target: number, state: { resized: boolean }): Promise<number> {
  let m = await measure(ctx.tabId);
  if (Math.abs(m.vw - target) <= 1) return m.vw;
  let zoom = await chrome.tabs.getZoom(ctx.tabId);
  if (!state.resized) {
    state.resized = true;
    try {
      const win = await chrome.windows.get(ctx.windowId);
      const innerDip = m.vw * zoom;
      await chrome.windows.update(ctx.windowId, { width: Math.round((win.width ?? 0) + (target - innerDip)) });
      await sleep(250);
      if (zoom !== 1) {
        await chrome.tabs.setZoomSettings(ctx.tabId, { mode: 'automatic', scope: 'per-tab' });
        await chrome.tabs.setZoom(ctx.tabId, 1);
        await sleep(150);
        zoom = 1;
      }
      m = await measure(ctx.tabId);
      if (Math.abs(m.vw - target) <= 1) return m.vw;
    } catch {
      // a janela não muda de tamanho: segue para o zoom
    }
  }
  // zoom da aba; confere e corrige (até 3 vezes): logo depois de a janela mudar de
  // tamanho (ou de a aba mudar de janela), a primeira medida ainda pode ser a antiga
  for (let i = 0; i < 3; i++) {
    const z = clamp((m.vw * zoom) / target, 0.25, 5);
    if (Math.abs(z - zoom) < 0.0005 && Math.abs(m.vw - target) <= 1) break;
    await chrome.tabs.setZoomSettings(ctx.tabId, { mode: 'automatic', scope: 'per-tab' });
    await chrome.tabs.setZoom(ctx.tabId, z);
    await sleep(200);
    zoom = await chrome.tabs.getZoom(ctx.tabId);
    m = await measure(ctx.tabId);
    if (Math.abs(m.vw - target) <= 1) break;
  }
  return m.vw;
}

/**
 * Arruma tudo no fim (ou quando a página da extensão fecha no meio): a aba do usuário
 * volta ao endereço, à janela e à posição de antes; a janela de captura fecha; a
 * permissão <all_urls> pedida para o lote é devolvida.
 */
export async function restoreContext(ctx: CaptureContext): Promise<void> {
  try {
    if (ctx.mode === 'own-tab') {
      const tab = await chrome.tabs.get(ctx.tabId).catch(() => undefined);
      if (tab) {
        if (ctx.origUrl && tab.url !== ctx.origUrl) await navigate(ctx.tabId, ctx.origUrl, 15000);
        if (ctx.origZoomScope) {
          await chrome.tabs.setZoomSettings(ctx.tabId, { mode: 'automatic', scope: ctx.origZoomScope }).catch(() => undefined);
        }
        const orig = ctx.origWindowId !== undefined ? await chrome.windows.get(ctx.origWindowId).catch(() => undefined) : undefined;
        if (orig) {
          await chrome.tabs.move(ctx.tabId, { windowId: orig.id!, index: ctx.origIndex ?? -1 });
        } else if (tab.windowId === ctx.windowId) {
          // a janela de origem fechou: a aba ganha uma janela normal
          await chrome.windows.create({ tabId: ctx.tabId, type: 'normal', focused: false });
        }
        // de volta ao grupo de abas (chrome.tabs.group, Chrome 88+), se ele ainda existir
        if (ctx.origGroupId !== undefined && orig) await chrome.tabs.group({ groupId: ctx.origGroupId, tabIds: ctx.tabId }).catch(() => undefined);
        if (ctx.origPinned) await chrome.tabs.update(ctx.tabId, { pinned: true }).catch(() => undefined);
      }
      // a janela de captura fecha sozinha ao ficar sem abas; se sobrou, fecha
      await chrome.windows.remove(ctx.windowId).catch(() => undefined);
    } else {
      await chrome.windows.remove(ctx.windowId).catch(() => undefined);
    }
    if (ctx.removeAllUrls) await chrome.permissions.remove({ origins: ['<all_urls>'] }).catch(() => false);
    if (ctx.appTabId !== undefined) {
      const app = await chrome.tabs.get(ctx.appTabId).catch(() => undefined);
      if (app) {
        await chrome.tabs.update(app.id!, { active: true }).catch(() => undefined);
        await chrome.windows.update(app.windowId, { focused: true }).catch(() => undefined);
      }
    }
  } finally {
    await dropContext(ctx.batchId);
  }
}
