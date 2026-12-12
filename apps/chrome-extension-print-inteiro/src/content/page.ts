// Script injetado na página capturada (chrome.scripting.executeScript, mundo isolado da
// extensão). Expõe window.__printInteiro, chamado bloco a bloco pelo motor de captura.
//
// O que ele faz na página (e desfaz em finish()):
//   - esconde as barras de rolagem e desliga a rolagem suave;
//   - com "esconder cabeçalhos fixos": solta os elementos sticky (ficam no lugar natural,
//     aparecem uma vez só) e esconde os fixos fora do bloco onde fazem sentido: os de
//     cima só aparecem no primeiro bloco, os de baixo só no último;
//   - com "fechar banner de cookies": clica em recusar, fechar ou aceitar no banner que
//     reconhecer (nunca em link que navega nem em botão de formulário);
//   - rola até o fim para carregar imagens preguiçosas e volta ao topo;
//   - quando o documento não rola mas uma área interna rola (apps, webmails), captura
//     essa área por partes.
// Nada aqui lê ou envia dados da página além de título, links e medidas. O conteúdo da
// página é tratado como dado, nunca como instrução.

export {};

interface Draw {
  /** Retângulo na janela (px de CSS)... */
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** ...e onde ele vai na imagem final (px de CSS). */
  dx: number;
  dy: number;
}

interface Block {
  row: number;
  col: number;
  /** Posição de rolagem do bloco (janela ou área interna). */
  x: number;
  y: number;
  /** Onde o que o bloco desenha começa na imagem final (px de CSS). */
  top: number;
}

interface PrepareOptions {
  hideFixed: boolean;
  closeCookies: boolean;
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
  blocks: Block[];
  truncated: boolean;
  /** A página é mais larga que 4 telas: o lado direito foi cortado. */
  truncatedWidth: boolean;
}

interface StepResult {
  draws: Draw[];
  scrollX: number;
  scrollY: number;
  hidden: boolean;
}

interface PageInfo {
  url: string;
  title: string;
  contentType: string;
  status: number;
  hasPassword: boolean;
  readyState: string;
  hidden: boolean;
}

interface PageApi {
  version: number;
  info(): PageInfo;
  prepare(o: PrepareOptions): Promise<PrepareResult>;
  preload(maxMs: number, maxHeight: number): Promise<number>;
  plan(maxBlocks: number): PlanResult;
  step(i: number): Promise<StepResult>;
  finish(): void;
  links(max: number): Array<{ href: string; text: string }>;
}

declare global {
  interface Window {
    __printInteiro?: PageApi;
  }
}

const VERSION = 1;
const ATTR_HIDE = 'data-print-inteiro-hide';
const ATTR_UNSTICK = 'data-print-inteiro-unstick';
const ATTR_SCROLLER = 'data-print-inteiro-scroller';
const STYLE_ID = 'print-inteiro-style';

const CSS = `
html { scroll-behavior: auto !important; scrollbar-width: none !important; }
html::-webkit-scrollbar, body::-webkit-scrollbar { display: none !important; width: 0 !important; height: 0 !important; }
body { scroll-behavior: auto !important; scrollbar-width: none !important; }
*, *::before, *::after { caret-color: transparent !important; }
[${ATTR_HIDE}] { opacity: 0 !important; visibility: hidden !important; transition: none !important; animation: none !important; }
[${ATTR_UNSTICK}] { position: relative !important; inset: auto !important; }
[${ATTR_SCROLLER}] { scroll-behavior: auto !important; scrollbar-width: none !important; }
[${ATTR_SCROLLER}]::-webkit-scrollbar { display: none !important; }
`;

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Um quadro pintado (com prazo: numa aba escondida o requestAnimationFrame não roda). */
function frame(): Promise<void> {
  return new Promise<void>((resolve) => {
    let done = false;
    const end = () => {
      if (!done) {
        done = true;
        resolve();
      }
    };
    requestAnimationFrame(() => requestAnimationFrame(end));
    setTimeout(end, 250);
  });
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

function visible(el: Element): boolean {
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const cs = getComputedStyle(el);
  return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05;
}

/** Percorre os elementos, inclusive dentro de shadow roots abertos. */
function* allElements(root: Document | ShadowRoot = document): Generator<HTMLElement> {
  const stack: Array<Document | ShadowRoot> = [root];
  while (stack.length) {
    const r = stack.pop()!;
    const walker = document.createTreeWalker(r, NodeFilter.SHOW_ELEMENT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n as HTMLElement;
      yield el;
      if (el.shadowRoot) stack.push(el.shadowRoot);
    }
  }
}

function create(): PageApi {
  let style: HTMLStyleElement | null = null;
  let opts: PrepareOptions = { hideFixed: true, closeCookies: false };
  let mode: 'window' | 'element' = 'window';
  let scroller: HTMLElement | null = null;
  let startX = 0;
  let startY = 0;
  let startScrollTop = 0;
  const known = new WeakSet<Element>();
  const fixed: Array<{ el: HTMLElement; kind: 'top' | 'bottom' }> = [];
  const touched = new Set<HTMLElement>();
  let plan: PlanResult | null = null;
  /** Geometria da área interna (modo element). */
  let geo = { T: 0, L: 0, W: 0, H: 0, SH: 0, B: 0 };

  const vw = () => window.innerWidth;
  const vh = () => window.innerHeight;

  function docHeight(): number {
    const d = document.documentElement;
    const b = document.body;
    return Math.max(d.scrollHeight, b ? b.scrollHeight : 0, d.clientHeight);
  }
  function docWidth(): number {
    const d = document.documentElement;
    const b = document.body;
    return Math.max(d.scrollWidth, b ? b.scrollWidth : 0, d.clientWidth);
  }

  /** Elementos fixos e sticky ainda não vistos. */
  function scanFixed() {
    if (!opts.hideFixed) return;
    const W = vw();
    const H = vh();
    for (const el of allElements()) {
      if (known.has(el)) continue;
      const cs = getComputedStyle(el);
      if (cs.position === 'sticky') {
        known.add(el);
        el.setAttribute(ATTR_UNSTICK, '');
        touched.add(el);
        continue;
      }
      if (cs.position !== 'fixed') continue;
      const r = el.getBoundingClientRect();
      // ainda invisível (ex.: aparece ao rolar): fica para a próxima varredura
      if (r.width < 1 || r.height < 1 || cs.display === 'none') continue;
      known.add(el);
      const area = Math.max(0, Math.min(r.right, W) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, H) - Math.max(r.top, 0));
      // ocupa quase a tela toda: fundo fixo ou camada sobre a página; fica como está
      if (area > 0.6 * W * H) continue;
      fixed.push({ el, kind: (r.top + r.bottom) / 2 < H / 2 ? 'top' : 'bottom' });
    }
  }

  function applyFixed(row: number, rows: number) {
    if (!opts.hideFixed) return;
    for (const f of fixed) {
      const show = rows <= 1 || (f.kind === 'top' ? row === 0 : row === rows - 1);
      if (show) f.el.removeAttribute(ATTR_HIDE);
      else {
        f.el.setAttribute(ATTR_HIDE, '');
        touched.add(f.el);
      }
    }
  }

  function findScroller(): HTMLElement | null {
    const W = vw();
    const H = vh();
    let best: HTMLElement | null = null;
    let bestArea = 0;
    for (const el of allElements()) {
      if (el.scrollHeight <= el.clientHeight + 20) continue;
      const cs = getComputedStyle(el);
      if (!/(auto|scroll|overlay)/.test(cs.overflowY)) continue;
      const r = el.getBoundingClientRect();
      const area = Math.max(0, Math.min(r.right, W) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, H) - Math.max(r.top, 0));
      if (area < 0.3 * W * H) continue;
      if (area > bestArea || (area === bestArea && best && el.scrollHeight > best.scrollHeight)) {
        best = el;
        bestArea = area;
      }
    }
    return best;
  }

  function scrollMax(): number {
    if (mode === 'element' && scroller) return Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    return Math.max(0, docHeight() - vh());
  }

  function scrollToY(y: number, x = 0) {
    if (mode === 'element' && scroller) scroller.scrollTop = y;
    else window.scrollTo({ left: x, top: y, behavior: 'instant' as ScrollBehavior });
  }

  /** Espera as imagens visíveis (ou todas) terminarem de carregar, com prazo. */
  async function waitImages(onlyVisible: boolean, ms: number) {
    const H = vh();
    const imgs: HTMLImageElement[] = [];
    for (const img of Array.from(document.images)) {
      if (img.complete || !img.currentSrc) continue;
      if (onlyVisible) {
        const r = img.getBoundingClientRect();
        if (r.bottom < 0 || r.top > H) continue;
      }
      imgs.push(img);
      if (imgs.length >= 300) break;
    }
    if (!imgs.length) return;
    await Promise.race([Promise.allSettled(imgs.map((i) => i.decode())), wait(ms)]);
  }

  /** Banner de cookies: recusar > fechar > aceitar. Devolve o que clicou (ou ''). */
  function closeCookieBanner(): string {
    const KNOWN: Array<[string, string]> = [
      ['#onetrust-reject-all-handler', 'onetrust'],
      ['#onetrust-accept-btn-handler', 'onetrust'],
      ['#CybotCookiebotDialogBodyButtonDecline', 'cookiebot'],
      ['#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll', 'cookiebot'],
      ['#didomi-notice-disagree-button', 'didomi'],
      ['#didomi-notice-agree-button', 'didomi'],
      ['.cky-btn-reject', 'cookieyes'],
      ['.cky-btn-accept', 'cookieyes'],
      ['.cmplz-btn.cmplz-deny', 'complianz'],
      ['.cmplz-btn.cmplz-accept', 'complianz'],
      ['.osano-cm-denyAll', 'osano'],
      ['.osano-cm-accept-all', 'osano'],
      ['.fc-cta-do-not-consent', 'funding-choices'],
      ['.fc-cta-consent', 'funding-choices'],
      ['button[data-testid="uc-deny-all-button"]', 'usercentrics'],
      ['button[data-testid="uc-accept-all-button"]', 'usercentrics'],
    ];
    const roots: Array<Document | ShadowRoot> = [document];
    for (const el of allElements()) if (el.shadowRoot) roots.push(el.shadowRoot);
    for (const [sel, name] of KNOWN) {
      for (const root of roots) {
        const el = root.querySelector<HTMLElement>(sel);
        if (el && visible(el) && safeToClick(el)) {
          el.click();
          return name;
        }
      }
    }
    const REJECT = /^(recusar|rejeitar|recusar todos|rejeitar todos|nao aceito|nao aceitar|somente (os )?(cookies )?necessarios|apenas (os )?(cookies )?necessarios|usar apenas necessarios|reject|reject all|decline|decline all|deny|only necessary|necessary only|use necessary cookies only)$/;
    const CLOSE = /^(fechar|close|dismiss|x|×|✕|✖)$/;
    const ACCEPT = /^(aceitar|aceito|aceitar todos|aceitar tudo|aceitar cookies|aceitar e fechar|concordo|concordar|entendi|ok|ok, entendi|permitir|permitir todos|accept|accept all|accept cookies|allow|allow all|i agree|agree|got it)$/;
    const candidates: Array<{ el: HTMLElement; label: string }> = [];
    for (const el of allElements()) {
      if (!el.matches('button, [role="button"], a, input[type="button"]')) continue;
      if (!visible(el) || !safeToClick(el)) continue;
      const label = fold((el instanceof HTMLInputElement ? el.value : el.innerText) || el.getAttribute('aria-label') || el.title || '');
      if (!label || label.length > 40) continue;
      if (!inCookieBox(el)) continue;
      candidates.push({ el, label });
    }
    for (const re of [REJECT, CLOSE, ACCEPT]) {
      const c = candidates.find((x) => re.test(x.label));
      if (c) {
        c.el.click();
        return c.label;
      }
    }
    return '';
  }

  /** Não clica em link que navega nem em botão dentro de formulário (enviaria o formulário). */
  function safeToClick(el: HTMLElement): boolean {
    if (el.closest('form')) return false;
    if (el instanceof HTMLAnchorElement) {
      const href = (el.getAttribute('href') || '').trim();
      if (href && href !== '#' && !href.startsWith('#') && !/^javascript:\s*(void\(0\);?)?$/i.test(href)) return false;
    }
    return true;
  }

  /** O botão está dentro de um aviso de cookies (sobe até 8 níveis procurando o texto). */
  function inCookieBox(el: HTMLElement): boolean {
    let n: HTMLElement | null = el;
    for (let i = 0; i < 8 && n; i++) {
      const text = fold(n.innerText || '').slice(0, 3000);
      if (/cookie|lgpd|gdpr|consent|privacidade|privacy/.test(text) || /cookie|consent|lgpd|gdpr/i.test(`${n.id} ${n.className}`)) return true;
      n = n.parentElement || ((n.getRootNode() as ShadowRoot).host as HTMLElement | null) || null;
    }
    return false;
  }

  const api: PageApi = {
    version: VERSION,

    info() {
      const nav = performance.getEntriesByType('navigation')[0] as (PerformanceNavigationTiming & { responseStatus?: number }) | undefined;
      const pwd = Array.from(document.querySelectorAll('input[type="password"]')).some((el) => visible(el));
      return {
        url: location.href,
        title: document.title,
        contentType: document.contentType,
        status: nav && typeof nav.responseStatus === 'number' ? nav.responseStatus : 0,
        hasPassword: pwd,
        readyState: document.readyState,
        hidden: document.visibilityState === 'hidden',
      };
    },

    async prepare(o) {
      opts = o;
      const notes: string[] = [];
      startX = window.scrollX;
      startY = window.scrollY;
      if (!style) {
        style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = CSS;
        (document.head || document.documentElement).appendChild(style);
      }
      let cookie = '';
      if (o.closeCookies) {
        cookie = closeCookieBanner();
        if (cookie) {
          await wait(700);
          // alguns banners têm duas etapas
          const again = closeCookieBanner();
          if (again) await wait(500);
        } else notes.push('cookie-nao-encontrado');
      }
      // o documento não rola, mas uma área interna rola: captura a área
      if (docHeight() <= vh() + 2) {
        scroller = findScroller();
        if (scroller) {
          mode = 'element';
          startScrollTop = scroller.scrollTop;
          scroller.setAttribute(ATTR_SCROLLER, '');
          touched.add(scroller);
          notes.push('area-interna');
        }
      }
      scrollToY(0);
      await frame();
      scanFixed();
      return { url: location.href, title: document.title, contentType: document.contentType, vw: vw(), vh: vh(), dpr: window.devicePixelRatio, mode, cookie, notes };
    },

    async preload(maxMs, maxHeight) {
      const t0 = performance.now();
      for (const img of Array.from(document.querySelectorAll<HTMLImageElement>('img[loading="lazy"]'))) img.loading = 'eager';
      const stepH = mode === 'element' && scroller ? scroller.clientHeight : vh();
      let pos = 0;
      let stalls = 0;
      while (performance.now() - t0 < maxMs) {
        const max = scrollMax();
        if (pos >= max) {
          // no fim: espera um pouco para ver se a página cresce (rolagem infinita)
          await wait(350);
          if (scrollMax() <= max && ++stalls >= 2) break;
          continue;
        }
        stalls = 0;
        pos = Math.min(pos + stepH, max);
        scrollToY(pos);
        await frame();
        await wait(80);
        const total = mode === 'element' && scroller ? scroller.scrollHeight : docHeight();
        if (total > maxHeight) break;
      }
      scrollToY(0);
      await frame();
      await waitImages(false, 3000);
      try {
        await Promise.race([document.fonts.ready, wait(2000)]);
      } catch {
        // sem fontes: segue
      }
      await frame();
      return mode === 'element' && scroller ? scroller.scrollHeight : docHeight();
    },

    plan(maxBlocks) {
      const W = vw();
      const H = vh();
      const blocks: Block[] = [];
      let width = W;
      let height: number;
      let rows: number;
      let cols = 1;
      let truncated = false;
      let truncatedWidth = false;
      if (mode === 'element' && scroller) {
        const r = scroller.getBoundingClientRect();
        const T = Math.max(0, Math.round(r.top));
        const L = Math.max(0, Math.round(r.left));
        const Wc = Math.min(scroller.clientWidth, W - L);
        const Hc = Math.min(scroller.clientHeight, H - T);
        let SH = scroller.scrollHeight;
        rows = Math.max(1, Math.ceil((SH - Hc) / Hc) + 1);
        if (rows > maxBlocks) {
          rows = maxBlocks;
          SH = Hc * rows;
          truncated = true;
        }
        const B = Math.max(0, H - (T + Hc));
        geo = { T, L, W: Wc, H: Hc, SH, B };
        for (let i = 0; i < rows; i++) {
          const y = Math.min(i * Hc, Math.max(0, SH - Hc));
          blocks.push({ row: i, col: 0, x: 0, y, top: i === 0 ? 0 : T + y });
        }
        height = T + SH + B;
      } else {
        const fullW = docWidth();
        if (fullW > W + 20) {
          cols = Math.min(4, Math.ceil(fullW / W));
          width = Math.min(fullW, cols * W);
          truncatedWidth = fullW > width;
        }
        height = docHeight();
        const maxRows = Math.max(1, Math.floor(maxBlocks / cols));
        rows = height <= H ? 1 : Math.ceil((height - H) / H) + 1;
        if (rows > maxRows) {
          rows = maxRows;
          height = rows * H;
          truncated = true;
        }
        for (let i = 0; i < rows; i++) {
          const y = i === rows - 1 ? Math.max(0, height - H) : i * H;
          for (let c = 0; c < cols; c++) blocks.push({ row: i, col: c, x: c === cols - 1 ? Math.max(0, width - W) : c * W, y, top: y });
        }
      }
      plan = { width, height, rows, cols, blocks, truncated, truncatedWidth };
      return plan;
    },

    async step(i) {
      if (!plan) throw new Error('sem-plano');
      const b = plan.blocks[i];
      applyFixed(b.row, plan.rows);
      scrollToY(b.y, b.x);
      await frame();
      await wait(60);
      // imagens que entraram na tela agora (carregadores por JavaScript)
      await waitImages(true, 1200);
      if (i === 1 || (i > 0 && i % 8 === 0)) {
        // elementos que só ficam fixos depois de rolar
        scanFixed();
        applyFixed(b.row, plan.rows);
        await frame();
      }
      const W = vw();
      const H = vh();
      const draws: Draw[] = [];
      if (mode === 'element' && scroller) {
        const st = scroller.scrollTop;
        const { T, L, W: Wc, H: Hc, SH, B } = geo;
        if (b.row === 0) draws.push({ sx: 0, sy: 0, sw: W, sh: T + Hc, dx: 0, dy: 0 });
        else draws.push({ sx: L, sy: T, sw: Wc, sh: Hc, dx: L, dy: T + st });
        if (b.row === plan.rows - 1 && B > 0) draws.push({ sx: 0, sy: T + Hc, sw: W, sh: B, dx: 0, dy: T + SH });
        return { draws, scrollX: 0, scrollY: st, hidden: document.visibilityState === 'hidden' };
      }
      draws.push({ sx: 0, sy: 0, sw: W, sh: H, dx: window.scrollX, dy: window.scrollY });
      return { draws, scrollX: window.scrollX, scrollY: window.scrollY, hidden: document.visibilityState === 'hidden' };
    },

    finish() {
      for (const el of touched) {
        el.removeAttribute(ATTR_HIDE);
        el.removeAttribute(ATTR_UNSTICK);
        el.removeAttribute(ATTR_SCROLLER);
      }
      touched.clear();
      if (mode === 'element' && scroller) scroller.scrollTop = startScrollTop;
      style?.remove();
      style = null;
      window.scrollTo({ left: startX, top: startY, behavior: 'instant' as ScrollBehavior });
    },

    links(max) {
      const out: Array<{ href: string; text: string }> = [];
      const seen = new Set<string>();
      for (const a of Array.from(document.querySelectorAll('a[href], area[href]'))) {
        let href = '';
        try {
          href = new URL(a.getAttribute('href') || '', document.baseURI).href;
        } catch {
          continue;
        }
        if (seen.has(href)) continue;
        seen.add(href);
        const el = a as HTMLElement;
        const text = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || '').replace(/\s+/g, ' ').trim().slice(0, 200);
        out.push({ href, text });
        if (out.length >= max) break;
      }
      return out;
    },
  };
  return api;
}

if (!window.__printInteiro || window.__printInteiro.version !== VERSION) window.__printInteiro = create();
