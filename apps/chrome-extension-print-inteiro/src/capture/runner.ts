// Execução de um lote do modo site: uma página por vez, com intervalo entre elas.
//
// Para cada página:
//   1. (modo own-tab, com permissão do site) conferência prévia com HEAD: se a página
//      redireciona para outro site, dá erro HTTP ou é um arquivo, ela é marcada sem
//      navegar (navegar para outro site faria o Chrome retirar o activeTab da aba);
//   2. navega e espera carregar (até 30 s; passou disso, "falhou: tempo esgotado");
//   3. confere onde parou: outro site, página de erro, login (redirecionou para uma
//      página de entrar), código HTTP de erro;
//   4. ajusta a largura (janela ou zoom da aba), espera o tempo extra e captura.
// Pausar e continuar valem entre páginas; cancelar interrompe também no meio dos blocos.
// Páginas que falham ficam marcadas com o motivo e o lote segue.

import type { Batch, CaptureContext, CaptureItem, FailReason } from '../shared/types';
import { WIDTHS } from '../shared/types';
import { BETWEEN_PAGES_MS, PAGE_TIMEOUT_MS } from '../shared/settings';
import { deleteParts, putBatch, putItem, putPart, putThumb } from '../shared/db';
import { inScope, makeScope, normalizeUrl } from '../discovery/url';
import { errText, sleep } from '../shared/util';
import { CaptureError, captureTab, pageInfo, scriptFailReason, type PageInfo } from './engine';
import { CaptureQueue } from './throttle';
import { fitWidth, openCaptureWindow, restoreContext, saveContext, waitForLoad } from './window';

export type RunnerPhase = 'starting' | 'checking' | 'loading' | 'capturing' | 'waiting' | 'pausing' | 'paused' | 'need-permission' | 'hidden' | 'finishing' | 'done' | 'cancelled' | 'error';

export interface RunnerProgress {
  phase: RunnerPhase;
  /** Posição da página atual na fila (a partir de 0) e total da fila. */
  index: number;
  total: number;
  ok: number;
  failed: number;
  current?: CaptureItem;
  blocks?: { done: number; total: number };
  etaMs: number | null;
  /** Erro que parou o lote inteiro (ex.: a janela de captura não abriu). */
  error?: string;
}

export interface RunnerHooks {
  item(it: CaptureItem): void;
  progress(p: RunnerProgress): void;
  /**
   * O lote precisa de <all_urls> para seguir: a página pede com um clique do usuário.
   * `added` = a permissão não existia antes (o lote devolve no fim); se o usuário já
   * tinha liberado "em todos os sites", ela fica.
   */
  askAllUrls(reason: 'lost-access'): Promise<{ granted: boolean; added: boolean }>;
}

export interface RunnerOptions {
  batch: Batch;
  /** Páginas a capturar, na ordem. */
  items: CaptureItem[];
  mode: 'own-tab' | 'new-tab';
  /** Há permissão de host para o site (conferência prévia possível). */
  canPrecheck: boolean;
  /** <all_urls> foi pedido para este lote (devolver no fim). */
  removeAllUrls: boolean;
  appTabId?: number;
  screen: { availWidth: number; availHeight: number; availLeft?: number; availTop?: number };
  hooks: RunnerHooks;
  /** Para os testes: intervalo entre páginas e prazo de carregamento. */
  betweenMs?: number;
  pageTimeoutMs?: number;
}

/** Trecho inteiro do caminho que é página de entrar (login, entrar, wp-login.php...). */
const LOGIN_SEGMENT = /^(wp-)?(login|log-in|logon|signin|sign-in|entrar|auth|autenticacao|autenticar|sso|acesso-restrito)(\.[a-z0-9]{2,5})?$/i;
const LOGIN_QUERY = /[?&](returnurl|return_to|redirect|redirect_to|redirect_uri|next|continue|goto)=/i;

/** URL com cara de página de entrar (só vale quando a página redirecionou para ela). */
export function looksLikeLogin(url: string): boolean {
  try {
    const u = new URL(url);
    return u.pathname.split('/').some((seg) => LOGIN_SEGMENT.test(seg)) || LOGIN_QUERY.test(u.search);
  } catch {
    return false;
  }
}

export interface Precheck {
  status: number;
  finalUrl: string;
  type: string;
  /** Redirecionou para um endereço que a extensão não pode ler (outro site). */
  away?: boolean;
}

/** Conferência sem navegar (HEAD; GET se o servidor não aceitar HEAD). null = não deu para saber. */
export async function precheck(url: string, timeoutMs = 12000): Promise<Precheck | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const init: RequestInit = { credentials: 'include', redirect: 'follow', signal: ctrl.signal, cache: 'no-store' };
  try {
    let r = await fetch(url, { ...init, method: 'HEAD' });
    if (r.status === 405 || r.status === 501 || r.status === 400) {
      r = await fetch(url, { ...init, method: 'GET' });
      void r.body?.cancel();
    }
    return { status: r.status, finalUrl: r.url || url, type: r.headers.get('content-type') || '' };
  } catch {
    // seguir o redirecionamento falhou: pode ser outro site (sem permissão) ou rede
    try {
      const m = await fetch(url, { ...init, method: 'HEAD', redirect: 'manual' });
      if (m.type === 'opaqueredirect') return { status: 0, finalUrl: '', type: '', away: true };
    } catch {
      // rede: sem conferência
    }
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const NOT_PAGE = /^(image|audio|video|font)\/|^application\/(pdf|zip|octet-stream|x-|vnd\.|msword|json)/i;

export class BatchRunner {
  private paused = false;
  private cancelled = false;
  private resumeWaiters: Array<() => void> = [];
  private signal = { aborted: false };
  private queue = new CaptureQueue();
  private ctx: CaptureContext | null = null;
  private durations: number[] = [];
  private ok = 0;
  private failed = 0;
  private phase: RunnerPhase = 'starting';
  private index = 0;
  private current?: CaptureItem;
  private blocks?: { done: number; total: number };
  private hasAllUrls = false;
  private fatal: string | undefined;
  /** Parado esperando "Continuar" (e não terminando a página atual). */
  private idle = false;
  /** Cancela a espera do carregamento em curso (para "Cancelar" agir na hora). */
  private stopLoad: (() => void) | null = null;

  constructor(private o: RunnerOptions) {
    this.hasAllUrls = o.mode === 'new-tab' || o.removeAllUrls;
  }

  get isPaused() {
    return this.paused;
  }

  pause() {
    this.paused = true;
    this.emit();
  }

  resume() {
    this.paused = false;
    for (const w of this.resumeWaiters.splice(0)) w();
    this.emit();
  }

  cancel() {
    this.cancelled = true;
    this.signal.aborted = true;
    this.stopLoad?.();
    this.resume();
  }

  private emit(phase?: RunnerPhase) {
    if (phase) this.phase = phase;
    const remaining = this.o.items.length - this.ok - this.failed;
    const avg = this.durations.length ? this.durations.reduce((a, b) => a + b, 0) / this.durations.length : 0;
    const final = this.phase === 'done' || this.phase === 'cancelled' || this.phase === 'error';
    this.o.hooks.progress({
      phase: this.paused && !final ? (this.idle ? 'paused' : 'pausing') : this.phase,
      index: this.index,
      total: this.o.items.length,
      ok: this.ok,
      failed: this.failed,
      current: this.current,
      blocks: this.blocks,
      etaMs: avg ? Math.round(avg * Math.max(0, remaining)) : null,
      error: this.fatal,
    });
  }

  private async waitIfPaused() {
    if (!this.paused || this.cancelled) return;
    this.idle = true;
    this.emit();
    while (this.paused && !this.cancelled) await new Promise<void>((r) => this.resumeWaiters.push(r));
    this.idle = false;
  }

  private async save(it: CaptureItem) {
    await putItem(it);
    this.o.hooks.item(it);
  }

  private async fail(it: CaptureItem, reason: FailReason, detail = '') {
    it.status = 'failed';
    it.reason = reason;
    it.detail = detail.slice(0, 300);
    it.parts = [];
    this.failed++;
    await this.save(it);
  }

  /** A janela de captura ficou escondida: traz para a frente e espera ficar visível. */
  private async whileHidden() {
    if (!this.ctx) return;
    this.emit('hidden');
    let tried = false;
    for (;;) {
      if (this.cancelled) throw new CaptureError('cancelled');
      if (!tried) {
        tried = true;
        await chrome.windows.update(this.ctx.windowId, { focused: true, state: 'normal' }).catch(() => undefined);
      }
      await sleep(1000);
      const info = await pageInfo(this.ctx.tabId).catch(() => null);
      if (info && !info.hidden) break;
    }
    this.emit('capturing');
  }

  async run(): Promise<void> {
    const { batch } = this.o;
    const scope = makeScope(batch.startUrl, batch.settings.subdomains);
    const target = WIDTHS[batch.settings.width];
    const between = this.o.betweenMs ?? BETWEEN_PAGES_MS;
    const timeout = this.o.pageTimeoutMs ?? PAGE_TIMEOUT_MS;
    batch.state = 'running';
    await putBatch(batch);
    this.emit('starting');
    const fit = { resized: false };
    try {
      try {
        this.ctx = await openCaptureWindow({
        batchId: batch.id,
        mode: this.o.mode,
        cssWidth: target,
        sourceTabId: batch.sourceTabId,
        appTabId: this.o.appTabId,
        removeAllUrls: this.o.removeAllUrls,
          screen: this.o.screen,
        });
      } catch (e) {
        this.fatal = errText(e);
        return;
      }
      for (this.index = 0; this.index < this.o.items.length; this.index++) {
        await this.waitIfPaused();
        const it = this.o.items[this.index];
        if (this.cancelled) break;
        const t0 = Date.now();
        this.current = it;
        this.blocks = undefined;
        it.status = 'capturing';
        it.reason = undefined;
        it.detail = undefined;
        await this.save(it);
        await this.capturePage(it, scope, target, timeout, fit);
        if (it.status === 'capturing') await this.fail(it, 'cancelled');
        this.durations.push(Date.now() - t0 + between);
        this.emit();
        if (this.cancelled) break;
        if (this.index < this.o.items.length - 1) {
          this.emit('waiting');
          await sleep(between);
        }
      }
    } finally {
      this.emit('finishing');
      // o que não foi capturado (cancelado no meio, ou o lote parou com erro) fica marcado
      for (const it of this.o.items) {
        if (it.status === 'pending' || it.status === 'capturing') {
          it.status = 'failed';
          it.reason = this.fatal ? 'capture' : 'cancelled';
          if (this.fatal) it.detail = this.fatal.slice(0, 300);
          this.failed++;
          await this.save(it);
        }
      }
      if (this.ctx) await restoreContext(this.ctx).catch(() => undefined);
      batch.state = this.cancelled || this.fatal ? 'cancelled' : 'done';
      await putBatch(batch);
      this.current = undefined;
      this.emit(this.fatal ? 'error' : this.cancelled ? 'cancelled' : 'done');
    }
  }

  private async capturePage(it: CaptureItem, scope: ReturnType<typeof makeScope>, target: number, timeout: number, fit: { resized: boolean }, retried = false): Promise<void> {
    const ctx = this.ctx!;
    const { settings } = this.o.batch;
    // 1. conferência prévia (só protege o activeTab do modo own-tab)
    if (this.o.mode === 'own-tab' && !this.hasAllUrls && this.o.canPrecheck) {
      this.emit('checking');
      const pre = await precheck(it.url);
      if (pre) {
        if (pre.away) return this.fail(it, 'other-site', 'redirect');
        let final: URL | null = null;
        try {
          final = new URL(pre.finalUrl);
        } catch {
          final = null;
        }
        if (final && !inScope(final, scope)) return this.fail(it, 'other-site', final.host);
        if (pre.status === 401) return this.fail(it, 'login', '401');
        if (pre.status >= 400) return this.fail(it, 'http', String(pre.status));
        if (NOT_PAGE.test(pre.type)) return this.fail(it, 'not-html', pre.type.split(';')[0]);
        if (final && normalizeUrl(final.href) !== normalizeUrl(it.url) && looksLikeLogin(final.href)) return this.fail(it, 'login', final.pathname);
      }
    }
    if (this.cancelled) return;
    // 2. navega (a espera pode ser cortada por "Cancelar")
    this.emit('loading');
    const load = waitForLoad(ctx.tabId, timeout);
    this.stopLoad = () => load.cancel();
    let nav: 'complete' | 'timeout' | 'closed';
    try {
      await chrome.tabs.update(ctx.tabId, { url: it.url });
      nav = await load.done;
    } catch {
      load.cancel();
      nav = 'closed';
    } finally {
      this.stopLoad = null;
    }
    if (this.cancelled) return;
    if (nav === 'closed') {
      await this.fail(it, 'closed');
      this.cancel();
      return;
    }
    if (nav === 'timeout') return this.fail(it, 'timeout', String(Math.round(timeout / 1000)));
    // 3. onde parou
    const tab = await chrome.tabs.get(ctx.tabId).catch(() => undefined);
    if (!tab) {
      await this.fail(it, 'closed');
      this.cancel();
      return;
    }
    if (!tab.url) {
      // sem acesso ao endereço: a aba foi para outro site e o activeTab caiu
      await this.fail(it, 'other-site', '');
      await this.recoverAccess();
      return;
    }
    let landed: URL;
    try {
      landed = new URL(tab.url);
    } catch {
      return this.fail(it, 'blocked', tab.url.slice(0, 100));
    }
    if (landed.protocol === 'chrome-error:') return this.fail(it, 'blocked');
    if (!inScope(landed, scope)) {
      await this.fail(it, 'other-site', landed.host);
      if (this.o.mode === 'own-tab' && !this.hasAllUrls) await this.recoverAccess();
      return;
    }
    let info: PageInfo;
    try {
      info = await pageInfo(ctx.tabId);
    } catch (e) {
      const msg = errText(e);
      const reason = scriptFailReason(msg);
      if (reason === 'no-access' && this.o.mode === 'own-tab' && !this.hasAllUrls && !retried) {
        if (await this.recoverAccess()) return this.capturePage(it, scope, target, timeout, fit, true);
      }
      return this.fail(it, reason, msg);
    }
    const redirected = normalizeUrl(landed.href) !== normalizeUrl(it.url);
    if (redirected && (looksLikeLogin(landed.href) || info.hasPassword)) return this.fail(it, 'login', landed.pathname);
    if (info.status === 401) return this.fail(it, 'login', '401');
    if (info.status >= 400) return this.fail(it, 'http', String(info.status));
    if (NOT_PAGE.test(info.contentType)) return this.fail(it, 'not-html', info.contentType);
    // 4. largura, espera extra e captura
    try {
      await fitWidth(ctx, target, fit);
    } catch {
      // segue com a largura que der
    }
    if (settings.extraWaitMs > 0) await sleep(settings.extraWaitMs);
    if (this.cancelled) return;
    this.emit('capturing');
    await deleteParts(it.id);
    it.rev = 0;
    try {
      const r = await captureTab({
        tabId: ctx.tabId,
        windowId: ctx.windowId,
        hideFixed: settings.hideFixed,
        closeCookies: settings.closeCookies,
        queue: this.queue,
        signal: this.signal,
        onProgress: (done, total, phase) => {
          if (phase === 'capture') {
            this.blocks = { done, total };
            this.emit('capturing');
          }
        },
        onHidden: () => this.whileHidden(),
        savePart: (index, blob, w, h) => putPart({ itemId: it.id, rev: 0, index, blob, w, h }),
        saveThumb: (blob) => putThumb(it.id, blob),
      });
      it.status = 'ok';
      it.title = r.title || info.title || it.title;
      it.url = it.url || r.url;
      it.parts = r.parts;
      it.cssWidth = r.cssWidth;
      it.scale = r.scale;
      it.height = r.height;
      it.truncated = r.truncated;
      it.notes = r.notes;
      it.capturedAt = Date.now();
      if (redirected) it.notes = [...(it.notes || []), `redirecionou:${landed.pathname}`];
      this.ok++;
      await this.save(it);
    } catch (e) {
      await deleteParts(it.id).catch(() => undefined);
      if (e instanceof CaptureError) {
        if (e.reason === 'no-access' && this.o.mode === 'own-tab' && !this.hasAllUrls && !retried) {
          if (await this.recoverAccess()) return this.capturePage(it, scope, target, timeout, fit, true);
        }
        return this.fail(it, e.reason, e.detail);
      }
      return this.fail(it, 'capture', errText(e));
    }
  }

  /** O activeTab caiu: pede <all_urls> (com um clique do usuário) para seguir o lote. */
  private async recoverAccess(): Promise<boolean> {
    if (this.hasAllUrls) return true;
    this.emit('need-permission');
    const answer = await this.o.hooks.askAllUrls('lost-access');
    if (answer.granted) {
      this.hasAllUrls = true;
      if (answer.added && this.ctx && !this.ctx.removeAllUrls) {
        this.ctx.removeAllUrls = true;
        await saveContext(this.ctx);
      }
      this.emit('loading');
      return true;
    }
    // sem acesso, o resto do lote não tem como ser capturado
    this.cancel();
    return false;
  }
}
