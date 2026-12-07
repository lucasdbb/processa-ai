// Leitor: lista as conversas, lê uma por vez em ritmo humano e manda o que leu ao
// documento offscreen, que monta o .zip.
//
// Duas fontes, nesta ordem:
//   1. Dados internos do WhatsApp Web (ponte src/page/bridge.ts): lê as mensagens que
//      o WhatsApp guarda na memória, sem abrir a conversa e sem depender da tela. Pede
//      mensagens antigas uma vez por pausa, como quem rola a conversa até o topo.
//   2. Leitura da tela (adapter.ts), o modo de reserva: abre a conversa e rola o
//      histórico. Usada quando os dados internos não estão disponíveis.
//
// Só leitura. Pela tela, clica apenas na conversa (para abri-la), no cabeçalho (para
// ver os dados do contato/grupo), em "Ver todos" da lista de membros e em "Ler mais"
// de mensagens longas. Nunca escreve, envia, apaga ou marca nada. Pela tela, conversas
// com mensagens não lidas são puladas: abri-las marcaria as mensagens como lidas. Pelos
// dados internos elas são lidas sem abrir e continuam não lidas.

import * as A from './adapter';
import * as S from './store';
import { blobToBase64, fetchBlob, imageFromElement, MAX_MEDIA_BYTES } from './media';
import { showBanner, hideBanner } from './banner';
import { labelsFor } from '../export/labels';
import { extensionFor } from '../export/names';
import { buildTimeline, reachedBefore } from '../export/timeline';
import { jitter, PACES, type Pace } from '../shared/pace';
import { PORT_PREFIX, type ChatNotes, type CsToOff, type OffToCs } from '../shared/protocol';
import { endOfDay, looksLikePhone, normalizePhone, parseRelativeDivider, startOfDay } from '../shared/parse';
import type { StoreChat, StoreChatInfo, StoreLoad, StoreMedia, StoreMembers, StoreMsg, StoreMsgs } from '../shared/store-types';
import { MEDIA_TYPES, mapStoreMsg } from '../shared/wa-map';
import type {
  ChatKind, ChatsRequest, ChatSummary, ContactsRequest, EndReason, ExportRequest, MessageType, RawContact, RawItem, RawMedia,
} from '../shared/types';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const MAX_SCROLLS = 20000;
/** Limite de segurança de cargas de mensagens antigas por conversa (dados internos). */
const MAX_LOADS = 5000;
/** Mensagens por pedido à ponte. */
const MSG_PAGE = 500;
const MEDIA_CHUNK = 768 * 1024;

const MEDIA_SLUG: Record<'pt-BR' | 'en', Partial<Record<MessageType, string>>> = {
  'pt-BR': { image: 'imagem', video: 'video', gif: 'gif', audio: 'audio', voice: 'voz', sticker: 'figurinha', document: 'documento' },
  en: { image: 'image', video: 'video', gif: 'gif', audio: 'audio', voice: 'voice', sticker: 'sticker', document: 'document' },
};

type ChatResult = { status: 'done' | 'partial' | 'skipped' | 'error'; reason: string; notes: ChatNotes; detail?: string };

/** Os dados internos não serviram para esta conversa (e nada foi enviado ainda): tenta pela tela. */
class StoreFallback extends Error {
  constructor(public code: string) {
    super(`dados-internos:${code}`);
  }
}

const errCode = (err: unknown) => (err instanceof S.StoreError ? err.code : String((err as Error)?.message || err).slice(0, 120));

/** Extensão de arquivo de reserva, quando o tipo da mídia não diz. */
const FALLBACK_EXT: Partial<Record<MessageType, string>> = { image: 'jpg', sticker: 'webp', video: 'mp4', gif: 'mp4', voice: 'ogg', audio: 'mp3' };

async function waitFor<T>(fn: () => T | null | undefined | false, timeoutMs: number, every = 150): Promise<T | null> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = fn();
    if (v) return v as T;
    if (Date.now() > end) return null;
    await sleep(every);
  }
}

export class Reader {
  busy = false;
  jobId: string | null = null;
  private cancelled = false;
  private port: chrome.runtime.Port | null = null;
  private acks = new Map<string, (ok: boolean) => void>();
  private pace: Pace = PACES.normal;
  private hiddenSince = 0;
  /** A leitura mexeu na tela (abriu conversa ou rolou a lista): no fim, devolve como estava. */
  private touchedScreen = false;

  // ─── Lista de conversas ───

  /** Lista as conversas: pelos dados internos, se possível; senão, rolando a lista da tela. */
  async listChats(): Promise<{ chats: ChatSummary[]; source: 'store' | 'dom' }> {
    const fromStore = await this.listFromStore().catch(() => null);
    if (fromStore && fromStore.length) return { chats: fromStore, source: 'store' };
    return { chats: await this.listFromScreen(), source: 'dom' };
  }

  private async listFromStore(): Promise<ChatSummary[] | null> {
    const hello = await S.ready(8000);
    if (!hello || !hello.store) return null;
    const list = await S.call<StoreChat[]>({ type: 'chats' }, 20000);
    if (!Array.isArray(list) || !list.length) return null;
    // ordem como a do WhatsApp: fixadas, depois as mais recentes; arquivadas no fim
    const sorted = [...list].sort((a, b) => Number(a.archived) - Number(b.archived) || Number(b.pinned) - Number(a.pinned) || b.t - a.t);
    const dup = new Map<string, number>();
    const totals = new Map<string, number>();
    for (const c of sorted) totals.set(A.fold(c.title), (totals.get(A.fold(c.title)) || 0) + 1);
    return sorted.map((c, i) => {
      const f = A.fold(c.title);
      const n = dup.get(f) || 0;
      dup.set(f, n + 1);
      return {
        key: `id:${c.id}`, id: c.id, source: 'store' as const, title: c.title, dupIndex: n, dupTotal: totals.get(f) || 1,
        unread: c.unread !== 0, unreadCount: c.unread, kind: c.kind, lastActivity: '', lastTs: c.t, offset: i, archived: c.archived,
      };
    });
  }

  private async listFromScreen(): Promise<ChatSummary[]> {
    const scroller = A.chatListScroller();
    if (!scroller) throw new A.InterfaceChanged('lista-de-conversas');
    scroller.scrollTop = 0;
    await sleep(250);
    const seen = new Map<string, A.RowInfo>();
    let atEndCount = 0;
    for (let step = 0; step < 600; step++) {
      for (const r of A.readRows()) {
        const k = `${Math.round(r.offset / 8)}|${r.title}`;
        seen.set(k, r);
      }
      const atEnd = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
      if (atEnd && ++atEndCount >= 2) break;
      scroller.scrollTop += Math.max(120, Math.floor(scroller.clientHeight * 0.8));
      await sleep(200);
    }
    scroller.scrollTop = 0;
    const rows = [...seen.values()].sort((a, b) => a.offset - b.offset);
    if (!rows.length && A.q('chatList')) {
      // a lista existe mas nenhuma linha foi reconhecida
      const anyText = (A.q('chatList')!.textContent || '').trim();
      if (anyText) throw new A.InterfaceChanged('itens-da-lista');
    }
    // nomes iguais (sem diferenciar acento e maiúscula, como em locateRow) ganham número
    const dup = new Map<string, number>();
    const totals = new Map<string, number>();
    for (const r of rows) totals.set(A.fold(r.title), (totals.get(A.fold(r.title)) || 0) + 1);
    return rows.map((r) => {
      const f = A.fold(r.title);
      const n = dup.get(f) || 0;
      dup.set(f, n + 1);
      const kind: ChatKind = r.groupHint ? 'group' : looksLikePhone(r.title) ? 'individual' : 'unknown';
      return {
        key: `${r.title}#${n}`, source: 'dom' as const, title: r.title, dupIndex: n, dupTotal: totals.get(f) || 1, unread: r.unread, kind, lastActivity: r.time, offset: r.offset,
      };
    });
  }

  /**
   * Acha a linha da conversa. Primeiro olha na posição em que ela estava quando a lista
   * foi lida (rápido); se a lista mudou de ordem, rola do topo contando os nomes iguais.
   */
  private async locateRow(chat: Pick<ChatSummary, 'title' | 'dupIndex'> & { offset?: number; dupTotal?: number }, ignoreCancel = false): Promise<A.RowInfo | null> {
    const scroller = A.chatListScroller();
    if (!scroller) throw new A.InterfaceChanged('lista-de-conversas');
    const wanted = A.fold(chat.title);
    const stop = () => !ignoreCancel && this.cancelled;
    const listStep = () => Math.max(120, Math.min(this.pace.step, 500));

    // nome único na lista: basta achá-lo perto da posição da listagem (sem rolar do topo)
    if (typeof chat.offset === 'number' && chat.dupTotal === 1) {
      scroller.scrollTop = Math.max(0, chat.offset - Math.floor(scroller.clientHeight / 2));
      await sleep(jitter(listStep()));
      const hit = A.readRows().find((r) => A.fold(r.title) === wanted);
      if (hit) return hit;
    }

    const offsets = new Map<number, number>();
    const found = (): A.RowInfo | null => {
      const same = A.readRows().filter((r) => A.fold(r.title) === wanted).sort((a, b) => a.offset - b.offset);
      for (const r of same) {
        const k = Math.round(r.offset / 8);
        if (!offsets.has(k)) offsets.set(k, offsets.size);
        if (offsets.get(k) === chat.dupIndex) return r;
      }
      return null;
    };
    scroller.scrollTop = 0;
    await sleep(jitter(listStep()));
    for (let step = 0; step < 4000 && !stop(); step++) {
      const row = found();
      if (row) return row;
      if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2) return null;
      scroller.scrollTop += Math.max(120, Math.floor(scroller.clientHeight * 0.8));
      await sleep(jitter(listStep()));
    }
    return null;
  }

  /** Abre a conversa. Recusa se ela tiver mensagens não lidas. */
  private async openChat(chat: Pick<ChatSummary, 'title' | 'dupIndex'> & { offset?: number; dupTotal?: number; unread?: boolean }): Promise<'ok' | 'unread' | 'became-unread' | 'not-found' | 'not-opened' | 'cancelled'> {
    this.touchedScreen = true;
    const row = await this.locateRow(chat);
    if (this.cancelled) return 'cancelled';
    if (!row) return 'not-found';
    row.el.scrollIntoView({ block: 'center' });
    await sleep(200);
    // confere de novo: pode ter chegado mensagem enquanto a lista rolava
    const fresh = A.readRows().find((r) => r.el === row.el) || row;
    // não lida agora, mas lida quando a lista foi montada: chegou mensagem no meio
    if (fresh.unread) return chat.unread === false ? 'became-unread' : 'unread';
    if (this.cancelled) return 'cancelled';
    // já é a conversa aberta (a linha está selecionada)
    if (fresh.el.getAttribute('aria-selected') === 'true' && A.fold(A.openChatTitle()) === A.fold(chat.title)) return 'ok';
    // marca da conversa anterior: o painel e a primeira mensagem; o título sozinho não
    // basta (duas conversas podem ter o mesmo nome)
    const beforeMain = A.q('main');
    const firstId = () => {
      const u = A.units().find((x) => x.node);
      return u && u.node ? u.node.getAttribute('data-id') || '' : '';
    };
    const beforeFirst = firstId();
    A.clickLikeUser(A.rowTarget(fresh.el));
    const ok = await waitFor(() => {
      if (A.fold(A.openChatTitle()) !== A.fold(chat.title)) return false;
      if (!beforeMain) return true;
      const mainNow = A.q('main');
      if (mainNow !== beforeMain) return true;
      const id = firstId();
      if (id && id !== beforeFirst) return true;
      return fresh.el.getAttribute('aria-selected') === 'true' && A.units().length > 0 && !beforeFirst;
    }, 8000);
    return ok ? 'ok' : 'not-opened';
  }

  // ─── Trabalho de exportação ───

  cancel(jobId: string): void {
    if (this.jobId === jobId) this.cancelled = true;
  }

  private post(msg: CsToOff): void {
    try {
      this.port?.postMessage(msg);
    } catch {
      this.cancelled = true;
    }
  }

  private total = 0;

  private progress(index: number, phase: string, read: number, paused = false): void {
    this.post({ t: 'progress', index, phase, read, paused });
    const text = paused
      ? chrome.i18n.getMessage('bannerPaused')
      : chrome.i18n.getMessage('bannerReading', [String(Math.max(index, 0) + 1), String(this.total)]);
    showBanner(text, paused);
  }

  private async pause(ms: number): Promise<void> {
    await sleep(jitter(ms));
    await this.waitVisible(-1);
  }

  /** Aba escondida: o Chrome desacelera a página e o WhatsApp para de desenhar. Espera voltar. */
  private async waitVisible(index: number): Promise<void> {
    if (document.visibilityState !== 'hidden') return;
    if (!this.hiddenSince) this.hiddenSince = Date.now();
    while (document.visibilityState === 'hidden' && !this.cancelled) {
      if (index >= 0) this.progress(index, 'paused', 0, true);
      await sleep(1000);
    }
    this.hiddenSince = 0;
    if (index >= 0) this.progress(index, 'reading', 0, false);
  }

  async run(jobId: string, request: ExportRequest): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.jobId = jobId;
    this.cancelled = false;
    this.pace = PACES[request.pace] || PACES.normal;
    this.total = request.chats.length;
    this.touchedScreen = false;
    const port = chrome.runtime.connect({ name: PORT_PREFIX + jobId });
    this.port = port;
    port.onMessage.addListener((msg: OffToCs) => {
      if (msg.t === 'media-ok') this.acks.get(msg.file)?.(msg.ok !== false);
      if (msg.t === 'abort') this.cancelled = true;
    });
    port.onDisconnect.addListener(() => {
      if (this.port !== port) return; // porta de uma exportação anterior
      this.port = null;
      this.cancelled = true;
    });
    this.post({ t: 'hello', jobId, langHint: document.documentElement.lang || navigator.language || '' });

    const initialTitle = A.openChatTitle();
    let endReason: EndReason = 'done';
    let detail = '';
    try {
      for (let i = 0; i < request.chats.length; i++) {
        if (this.cancelled) break;
        await this.waitVisible(i);
        this.post({ t: 'chat-begin', index: i });
        this.progress(i, 'open', 0);
        const chat = request.chats[i];
        try {
          const res = chat.source === 'store' && chat.id
            ? await this.fromStore(i, chat, request)
            : request.kind === 'chats'
              ? await this.exportChat(i, chat, request)
              : await this.exportContacts(i, chat, request);
          this.post({ t: 'chat-end', index: i, ...res });
        } catch (err) {
          if (err instanceof A.InterfaceChanged) {
            this.post({ t: 'chat-end', index: i, status: 'error', reason: 'interface-changed', notes: emptyNotes(), detail: err.part });
            endReason = 'interface-changed';
            detail = err.part;
            break;
          }
          this.post({ t: 'chat-end', index: i, status: 'error', reason: 'error', notes: emptyNotes(), detail: errCode(err) });
        }
        if (i < request.chats.length - 1 && !this.cancelled) await this.pause(this.pace.between);
      }
      if (this.cancelled && endReason === 'done') endReason = this.port ? 'cancelled' : 'error';
    } finally {
      await this.restore(initialTitle).catch(() => {});
      this.post({ t: 'end', reason: endReason, detail: endReason === 'done' ? '' : detail });
      hideBanner();
      this.busy = false;
      this.jobId = null;
      // o offscreen fecha a porta quando terminar o .zip
    }
  }

  /** No fim, volta para a conversa que estava aberta (ou fecha a que a extensão abriu). */
  private async restore(initialTitle: string): Promise<void> {
    // pelos dados internos nada foi aberto nem rolado: não há o que devolver
    if (!this.touchedScreen) return;
    const now = A.openChatTitle();
    let reopened = false;
    if (initialTitle && A.fold(now) === A.fold(initialTitle)) reopened = true;
    else if (initialTitle) {
      const row = await this.locateRow({ title: initialTitle, dupIndex: 0 }, true);
      if (row && !row.unread) {
        A.clickLikeUser(row.el);
        reopened = Boolean(await waitFor(() => A.fold(A.openChatTitle()) === A.fold(initialTitle), 4000));
      }
    }
    if (!reopened && A.openChatTitle()) {
      // fecha a conversa que a extensão abriu, para mensagens novas nela não serem
      // marcadas como lidas enquanto ninguém olha
      const target = document.activeElement instanceof HTMLElement ? document.activeElement : document.body;
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
    }
    const scroller = A.chatListScroller();
    if (scroller) scroller.scrollTop = 0;
  }

  // ─── Pelos dados internos (sem abrir a conversa) ───

  /**
   * Lê a conversa pelos dados internos. Se eles não servirem para ela antes de qualquer
   * envio, tenta pela tela (só se der para abrir sem marcar nada como lido).
   */
  private async fromStore(index: number, chat: ChatSummary, req: ExportRequest): Promise<ChatResult> {
    try {
      return req.kind === 'chats' ? await this.exportChatStore(index, chat, req) : await this.exportContactsStore(index, chat);
    } catch (err) {
      if (!(err instanceof StoreFallback)) throw err;
      const why = `dados-internos:${err.code}`;
      // pela tela, abrir uma não lida a marcaria como lida; nome repetido pode abrir a errada
      if (chat.unread) return { status: 'skipped', reason: 'unread', notes: emptyNotes(), detail: why };
      if (chat.dupTotal > 1) return { status: 'error', reason: 'store-failed', notes: emptyNotes(), detail: why };
      // daqui em diante a conversa é lida pela tela (o relatório e o painel dizem isso)
      this.post({ t: 'chat-meta', index, kind: chat.kind, phone: '', source: 'dom' });
      try {
        const screen: ChatResult = req.kind === 'chats'
          ? await this.exportChat(index, { ...chat, offset: -1 }, req)
          : await this.exportContacts(index, { ...chat, offset: -1 }, req);
        return { ...screen, detail: screen.detail || why };
      } catch (screenErr) {
        // a tela também não serviu: esta conversa fica com erro, as outras seguem
        if (screenErr instanceof A.InterfaceChanged) return { status: 'error', reason: 'interface-changed', notes: emptyNotes(), detail: `${why}; tela:${screenErr.part}` };
        throw screenErr;
      }
    }
  }

  private async exportChatStore(index: number, chat: ChatSummary, req: ChatsRequest): Promise<ChatResult> {
    const id = chat.id!;
    const notes: ChatNotes = { unrendered: 0, olderLoads: 0, stop: '', scrolls: 0 };
    const info = await S.call<StoreChatInfo | null>({ type: 'chat', id }, 15000).catch((err) => {
      throw new StoreFallback(errCode(err));
    });
    if (!info) throw new StoreFallback('conversa-nao-encontrada');
    this.post({ t: 'chat-meta', index, kind: info.kind, phone: info.phone, source: 'store' });

    const L = labelsFor(req.locale);
    const slugs = MEDIA_SLUG[req.locale];
    const startDay = req.from ? startOfDay(req.from) : null;
    const endDay = req.to ? endOfDay(req.to) : null;
    const startMs = startDay ? startDay.getTime() : -Infinity;
    const endMs = endDay ? endDay.getTime() : Infinity;
    const inRange = (item: RawItem) => typeof item.ts !== 'number' || (item.ts >= startMs && item.ts <= endMs);
    const seen = new Set<string>();
    let minOrder = 0;
    let maxOrder = -1;
    let mediaCount = 0;
    let mediaTried = 0;
    let oldestMs: number | null = null;

    /** Mídia de uma mensagem: pelo próprio WhatsApp Web, uma por vez, com pausa. */
    const fetchMedia = async (item: RawItem, msg: StoreMsg): Promise<boolean> => {
      const name = msg.filename || undefined;
      if (!req.includeMedia || !inRange(item)) {
        item.media = { status: 'skipped', name };
        return false;
      }
      if (!msg.media) {
        item.media = { status: 'not-loaded', name };
        return false;
      }
      if (this.cancelled) {
        item.media = { status: 'not-loaded', reason: 'cancelled', name };
        return false;
      }
      this.progress(index, 'media', ++mediaTried);
      const res = await S.call<StoreMedia>({ type: 'media', id, msg: msg.id, maxBytes: MAX_MEDIA_BYTES }, 150000).catch((err): StoreMedia => ({
        ok: false, status: 'not-loaded', reason: errCode(err),
      }));
      let saved = false;
      if (res.ok) {
        const blob = new Blob([res.data], { type: res.mime || msg.mime || 'application/octet-stream' });
        const n = String(++mediaCount).padStart(4, '0');
        // a data da mensagem na frente do nome: a pasta fica em ordem cronológica
        const when = msg.t > 0 ? `${fileStamp(new Date(msg.t * 1000))}-` : '';
        const file = `${L.folderMedia}/${when}${slugs[item.type] || 'midia'}-${n}.${extensionFor(blob.type, FALLBACK_EXT[item.type] || 'bin')}`;
        saved = await this.sendMedia(index, file, blob);
        item.media = saved ? { status: 'saved', file, mime: blob.type, bytes: blob.size, name } : { status: 'unavailable', reason: 'not-in-zip', name };
      } else {
        item.media = { status: res.status, reason: res.reason, name };
      }
      await this.pause(this.pace.step);
      return saved;
    };

    /**
     * Converte e envia um lote de mensagens. `older`: o lote é mais antigo que tudo o que
     * já foi enviado (ganha posições menores). Cada lote vai para o .zip assim que chega:
     * cancelar ou fechar a aba entrega o que já foi lido.
     */
    const take = async (msgs: StoreMsg[], older: boolean): Promise<void> => {
      const fresh = msgs.filter((m) => m && m.id && !seen.has(m.id));
      for (const m of fresh) seen.add(m.id);
      if (!fresh.length) return;
      const base = older && maxOrder >= 0 ? minOrder - fresh.length : maxOrder + 1;
      const batch: RawItem[] = [];
      const flush = () => {
        if (batch.length) this.post({ t: 'items', index, items: batch.splice(0, batch.length) });
      };
      // as mais recentes primeiro, como quem sobe a conversa
      const mapped = fresh.map((m, i) => ({ msg: m, item: mapStoreMsg(m, base + i, req.locale) }));
      for (const { msg } of mapped) if (msg.t > 0 && (oldestMs === null || msg.t * 1000 < oldestMs)) oldestMs = msg.t * 1000;
      for (let i = mapped.length - 1; i >= 0; i--) {
        const { item, msg } = mapped[i];
        if (!item) continue;
        if (MEDIA_TYPES.has(item.type) && (await fetchMedia(item, msg))) {
          // a mídia já está no .zip: a mensagem vai junto, na hora
          flush();
          this.post({ t: 'items', index, items: [item] });
          continue;
        }
        batch.push(item);
        if (batch.length >= 300) flush();
      }
      flush();
      if (maxOrder < 0) {
        minOrder = base;
        maxOrder = base + fresh.length - 1;
      } else if (older) {
        minOrder = base;
      } else {
        maxOrder = base + fresh.length - 1;
      }
      this.progress(index, 'reading', seen.size);
    };

    // 0. Primeira carga de mensagens antigas, antes de enviar qualquer coisa: se o
    //    carregador do WhatsApp não existir ou der erro, a conversa vai pela tela
    this.progress(index, 'older', 0);
    const first = await S.call<StoreLoad>({ type: 'load', id }, 45000).catch((err): StoreLoad => ({
      ok: false, reason: errCode(err), added: 0, total: 0, noEarlier: false, oldest: null,
    }));
    if (!first.ok && first.reason !== 'carregador-sem-efeito' && first.reason !== 'whatsapp-carregando') {
      throw new StoreFallback(first.reason || 'carregador');
    }
    if (first.ok && first.added > 0) notes.olderLoads++;

    // 1. O que o WhatsApp Web tem na memória agora (as mensagens mais recentes)
    this.progress(index, 'reading', 0);
    for (let from = 0, total = Infinity; from < total; from += MSG_PAGE) {
      const page = await S.call<StoreMsgs | null>({ type: 'msgs', id, from, count: MSG_PAGE }, 30000).catch((err) => {
        if (!seen.size) throw new StoreFallback(errCode(err));
        return null;
      });
      if (!page) {
        if (!seen.size && from === 0) throw new StoreFallback('mensagens-sumiram');
        break;
      }
      total = page.total;
      await take(page.msgs, false);
      if (this.cancelled) break;
    }
    // nenhuma mensagem nos dados internos, sem o WhatsApp dizer que a conversa acabou:
    // suspeito; a tela pode mostrar mais (nada foi enviado ainda)
    if (!seen.size && !first.noEarlier && !this.cancelled) throw new StoreFallback('sem-mensagens');

    // 2. Mensagens mais antigas, uma carga por pausa (o mesmo pedido que a tela faz ao
    //    chegar ao topo da conversa); cada carga é enviada assim que chega
    let stale = first.ok && first.added === 0 && !first.noEarlier ? 1 : 0;
    let busyWaits = 0;
    if (first.noEarlier) notes.stop = 'top';
    for (let round = 1; !first.noEarlier; round++) {
      if (this.cancelled) {
        notes.stop = 'cancelled';
        break;
      }
      if (oldestMs !== null && oldestMs < startMs) {
        notes.stop = 'period';
        break;
      }
      await this.pause(this.pace.older);
      if (this.cancelled) {
        notes.stop = 'cancelled';
        break;
      }
      this.progress(index, 'older', seen.size);
      const st = await S.call<StoreLoad>({ type: 'load', id }, 45000).catch((err): StoreLoad => ({
        ok: false, reason: errCode(err), added: 0, total: 0, noEarlier: false, oldest: null,
      }));
      if (st.ok && st.added > 0) {
        notes.olderLoads++;
        stale = 0;
        const page = await S.call<StoreMsgs | null>({ type: 'msgs', id, from: 0, count: Math.min(1000, st.added + 50) }, 30000).catch(() => null);
        if (page) await take(page.msgs, true);
      }
      if (st.noEarlier) {
        notes.stop = oldestMs !== null && oldestMs < startMs ? 'period' : 'top';
        break;
      }
      if (!st.ok) {
        if (st.reason === 'whatsapp-carregando' && ++busyWaits < 20) continue;
        // nada mais a carregar neste computador (ex.: histórico antigo só no celular)
        notes.stop = st.reason === 'carregador-sem-efeito' ? 'top' : 'stuck';
        break;
      }
      if (st.added === 0 && ++stale >= 3) {
        notes.stop = 'top';
        break;
      }
      if (notes.olderLoads >= MAX_LOADS) {
        notes.stop = 'limit';
        break;
      }
    }
    this.progress(index, 'reading', seen.size);

    if (first.noEarlier && oldestMs !== null && oldestMs < startMs) notes.stop = 'period';
    if (this.cancelled) return { status: seen.size ? 'partial' : 'error', reason: 'cancelled', notes: { ...notes, stop: 'cancelled' } };
    if (notes.stop === 'limit' || notes.stop === 'stuck') return { status: 'partial', reason: notes.stop, notes };
    return { status: 'done', reason: '', notes };
  }

  private async exportContactsStore(index: number, chat: ChatSummary): Promise<ChatResult> {
    const id = chat.id!;
    const info = await S.call<StoreChatInfo | null>({ type: 'chat', id }, 15000).catch((err) => {
      throw new StoreFallback(errCode(err));
    });
    if (!info) throw new StoreFallback('conversa-nao-encontrada');
    this.progress(index, 'info', 0);
    let contacts: RawContact[];
    if (info.kind === 'group') {
      const res = await S.call<StoreMembers | null>({ type: 'members', id }, 30000).catch((err) => {
        throw new StoreFallback(errCode(err));
      });
      if (!res || !res.members.length) throw new StoreFallback('membros-vazios');
      contacts = res.members.filter((m) => !m.me).map((m) => ({
        name: m.name, phone: m.phone, source: chat.title, sourceKind: 'group' as const, role: m.admin ? 'admin' as const : 'member' as const,
      }));
    } else {
      // sem número nos dados internos (ex.: identificador privado sem correspondência):
      // o painel de dados da tela pode mostrar; só se der para abrir sem marcar nada
      if (!info.phone && !chat.unread && chat.dupTotal === 1) throw new StoreFallback('sem-numero');
      contacts = [{ name: looksLikePhone(info.title) ? '' : info.title, phone: info.phone, source: chat.title, sourceKind: 'individual', role: '' }];
    }
    this.post({ t: 'chat-meta', index, kind: info.kind === 'group' ? 'group' : 'individual', phone: info.kind === 'group' ? '' : info.phone, source: 'store' });
    this.post({ t: 'contacts', index, contacts });
    this.progress(index, 'members', contacts.length);
    await this.pause(this.pace.step);
    if (this.cancelled) return { status: contacts.length ? 'partial' : 'error', reason: 'cancelled', notes: emptyNotes() };
    return { status: 'done', reason: '', notes: emptyNotes() };
  }

  // ─── Uma conversa (pela tela) ───

  private async exportChat(index: number, chat: ChatSummary, req: ChatsRequest): Promise<ChatResult> {
    const opened = await this.openChat(chat);
    if (opened !== 'ok') return { status: opened === 'unread' ? 'skipped' : 'error', reason: opened, notes: emptyNotes() };
    if (!A.q('main')) throw new A.InterfaceChanged('conversa');
    const first = await waitFor(() => A.units().length > 0, 5000);
    if (!first) throw new A.InterfaceChanged('mensagens');
    // linhas com hora mas sem a marca de mensagem: diz isso, antes de procurar a rolagem
    if (A.rowsLookLikeMessages(A.units())) throw new A.InterfaceChanged('mensagens');
    const firstBox = A.messageScroller();
    if (!firstBox) throw new A.InterfaceChanged('rolagem');

    const L = labelsFor(req.locale);
    const slugs = MEDIA_SLUG[req.locale];
    const orders = new Map<string, number>();
    const sent = new Set<string>();
    const tries = new Map<string, number>();
    const unrendered = new Set<string>();
    // mensagens com mídia ainda carregando: tentam de novo nas próximas leituras
    const pending = new Map<string, { item: RawItem; ref: A.MediaRef }>();
    const all: RawItem[] = [];
    const dataIds: string[] = [];
    let groupSignal = false;
    let kindSent = false;
    let mediaCount = 0;
    let recognized = 0;
    let scans = 0;
    const notes: ChatNotes = { unrendered: 0, olderLoads: 0, stop: '', scrolls: 0 };
    const now = new Date();
    const opts = { now, langHint: document.documentElement.lang || navigator.language || '' };

    const capture = async (key: string, type: MessageType, ref: A.MediaRef, node: HTMLElement, final: boolean): Promise<RawMedia | null | undefined> => {
      if (type === 'location' || type === 'contact' || type === 'poll') return undefined;
      if (!req.includeMedia) return { status: 'skipped', name: ref.name || undefined };
      if (ref.gone) return { status: 'unavailable', reason: 'expired', name: ref.name || undefined };
      if (ref.url.startsWith('blob:')) {
        let blob = await fetchBlob(ref.url);
        if (!blob && type === 'image') {
          const img = [...node.querySelectorAll('img')].find((i) => i.src === ref.url);
          if (img) blob = await imageFromElement(img);
        }
        if (!blob) return { status: 'unavailable', reason: 'fetch-failed' };
        if (blob.size > MAX_MEDIA_BYTES) return { status: 'unavailable', reason: 'too-large', bytes: blob.size };
        const n = String(++mediaCount).padStart(4, '0');
        const file = `${L.folderMedia}/${slugs[type] || 'midia'}-${n}.${extensionFor(blob.type, type === 'sticker' ? 'webp' : type === 'image' ? 'jpg' : 'bin')}`;
        const ok = await this.sendMedia(index, file, blob);
        // o offscreen confirma que a mídia entrou no .zip; sem confirmação, não conta como salva
        return ok ? { status: 'saved', file, mime: blob.type, bytes: blob.size, name: ref.name || undefined } : { status: 'unavailable', reason: 'not-in-zip' };
      }
      // sem arquivo na tela ainda: a imagem pode estar baixando; tenta de novo nas próximas leituras
      const n = (tries.get(key) || 0) + 1;
      tries.set(key, n);
      if (!final && n < 3 && (type === 'image' || type === 'sticker')) return null;
      return { status: ref.thumbnail ? 'thumbnail-only' : 'not-loaded', name: ref.name || undefined };
    };

    const scan = async (final = false): Promise<number> => {
      const main = A.q('main');
      if (main && A.expandReadMore(main)) await sleep(250);
      const list = A.units();
      // chaves na ordem da tela; linhas sem data-id usam a mensagem seguinte como âncora
      const keys: string[] = [];
      const meta: { unit: A.Unit; key: string; info?: { kind: 'divider' | 'system'; text: string } | null }[] = [];
      for (let i = 0; i < list.length; i++) {
        const unit = list[i];
        if (unit.node) {
          const key = unit.node.getAttribute('data-id') || '';
          keys.push(key);
          meta.push({ unit, key });
        } else {
          const info = A.parseRowWithoutId(unit.row, now);
          if (!info) continue;
          const next = list.slice(i + 1).find((u) => u.node);
          const anchor = next ? next.node!.getAttribute('data-id') : `fim:${keys[keys.length - 1] || ''}`;
          const key = `${info.kind === 'divider' ? 'div' : 'sys'}:${info.text}|${anchor}`;
          keys.push(key);
          meta.push({ unit, key, info });
        }
      }
      assignOrders(keys, orders);
      const batch: RawItem[] = [];
      for (const m of meta) {
        if (sent.has(m.key) || this.cancelled) continue;
        const order = orders.get(m.key)!;
        if (m.info) {
          const rel = m.info.kind === 'divider' ? parseRelativeDivider(m.info.text, new Date()) : null;
          const day = rel ? `${rel.y}-${String(rel.m).padStart(2, '0')}-${String(rel.d).padStart(2, '0')}` : undefined;
          batch.push({ key: m.key, order, kind: m.info.kind, fromMe: false, author: '', time: '', prePlain: '', text: m.info.text, type: m.info.kind === 'system' ? 'system' : 'text', quoted: '', day });
          sent.add(m.key);
          continue;
        }
        const node = m.unit.node!;
        const p = A.parseMessage(node);
        if (!p.rendered) {
          unrendered.add(m.key);
          continue;
        }
        unrendered.delete(m.key);
        if (p.item.prePlain || p.item.text || p.item.time || p.mediaRef) recognized++;
        if (p.groupSignal) groupSignal = true;
        const item: RawItem = { ...p.item, order };
        if (p.mediaRef) {
          const media = await capture(m.key, p.item.type, p.mediaRef, node, final);
          if (media === null) {
            pending.set(m.key, { item, ref: p.mediaRef });
            continue;
          }
          if (media) item.media = media;
        }
        pending.delete(m.key);
        sent.add(m.key);
        dataIds.push(m.key);
        if (item.media && item.media.status === 'saved') {
          // a mídia já está no .zip: a mensagem vai junto, na hora (se a aba fechar, não
          // fica mídia sem mensagem)
          all.push(item);
          this.post({ t: 'items', index, items: [item] });
        } else {
          batch.push(item);
        }
      }
      if (batch.length) {
        all.push(...batch);
        this.post({ t: 'items', index, items: batch });
        // tipo da conversa assim que der para saber (vale também se a leitura parar no meio)
        if (groupSignal && !kindSent) {
          kindSent = true;
          this.post({ t: 'chat-meta', index, kind: 'group', phone: '' });
        }
      }
      scans++;
      // linhas com hora mas sem a marca de mensagem (data-id): a estrutura mudou
      if (scans === 1 && A.rowsLookLikeMessages(list)) throw new A.InterfaceChanged('mensagens');
      // telas com mensagens, mas nenhuma reconhecível: a estrutura mudou
      if (scans >= 3 && dataIds.length === 0 && list.some((u) => u.node) && recognized === 0) throw new A.InterfaceChanged('conteudo-das-mensagens');
      return batch.length;
    };

    // começa do fim da conversa e sobe
    let box = firstBox;
    box.scrollTop = box.scrollHeight;
    await this.pause(this.pace.step);
    let staleTop = 0;
    let loadingWaits = 0;
    for (;;) {
      if (this.cancelled) {
        notes.stop = 'cancelled';
        break;
      }
      await this.waitVisible(index);
      // o WhatsApp pode trocar o elemento que rola: busca de novo a cada volta
      if (!A.q('main')) throw new A.InterfaceChanged('conversa');
      box = A.messageScroller() || box;
      await scan();
      this.progress(index, 'reading', sent.size);
      // datas sumiram da tela: para logo, em vez de ler a conversa inteira para exportar
      // mensagens sem data. Só conta mensagens de texto, que no WhatsApp trazem
      // data-pre-plain-text (fotos e figurinhas acima do primeiro separador ainda não
      // têm dia, e isso é normal)
      if (scans % 5 === 0 && undatedTextRatio(all, opts, 30) > 0.8) throw new A.InterfaceChanged('datas-das-mensagens');
      if (req.from && reachedBefore(all, req.from, opts)) {
        notes.stop = 'period';
        break;
      }
      if (notes.scrolls >= MAX_SCROLLS) {
        notes.stop = 'limit';
        break;
      }
      if (box.scrollTop <= 4) {
        // no topo: o WhatsApp busca mensagens antigas; espera no ritmo escolhido
        const before = box.scrollHeight;
        this.progress(index, 'older', sent.size);
        await this.pause(this.pace.older);
        if (box.scrollHeight > before + 4) {
          notes.olderLoads++;
          staleTop = 0;
          loadingWaits = 0;
          continue;
        }
        if (A.isLoadingOlder()) {
          // o WhatsApp diz que está carregando, mas não termina (ex.: celular sem internet)
          if (++loadingWaits >= 20) {
            notes.stop = 'stuck';
            break;
          }
          continue;
        }
        if (++staleTop >= 3) {
          notes.stop = 'top';
          break;
        }
        // cutuca a rolagem para o WhatsApp perceber o topo de novo
        box.scrollTop = 60;
        await sleep(150);
        box.scrollTop = 0;
        continue;
      }
      box.scrollTop = Math.max(0, box.scrollTop - Math.floor(box.clientHeight * 0.75));
      notes.scrolls++;
      await this.pause(this.pace.step);
    }
    await scan(true);
    // mídias que nunca terminaram de carregar entram com a situação final
    const late: RawItem[] = [];
    for (const [key, { item, ref }] of pending) {
      if (sent.has(key)) continue;
      late.push({ ...item, media: req.includeMedia ? { status: ref.thumbnail ? 'thumbnail-only' : 'not-loaded', name: ref.name || undefined } : { status: 'skipped' } });
      sent.add(key);
      dataIds.push(key);
    }
    if (late.length) {
      all.push(...late);
      this.post({ t: 'items', index, items: late });
    }
    // só contam as que ficaram entre mensagens lidas: as acima do ponto em que a leitura
    // parou (início do período, cancelamento) nunca foram alcançadas
    const sentOrders = all.map((i) => i.order);
    const oldestRead = sentOrders.length ? Math.min(...sentOrders) : Infinity;
    notes.unrendered = [...unrendered].filter((k) => (orders.get(k) ?? -Infinity) > oldestRead).length;

    const incoming = all.filter((i) => i.kind === 'msg' && !i.fromMe).length;
    const kind = A.kindFromSignals(chat.title, groupSignal, dataIds, incoming);
    const phone = kind === 'group' ? '' : A.phoneFromDataIds(dataIds) || (looksLikePhone(chat.title) ? normalizePhone(chat.title) : '');
    this.post({ t: 'chat-meta', index, kind, phone });

    if (this.cancelled) return { status: all.length ? 'partial' : 'error', reason: 'cancelled', notes };
    // conferência de qualidade (só com a conversa lida até o topo): mensagens de texto
    // sem data = a tela mudou de formato
    if (notes.stop === 'top' && undatedTextRatio(all, opts, 20) > 0.5) throw new A.InterfaceChanged('datas-das-mensagens');
    // parou por limite de rolagens ou carregamento travado: o que foi lido sai marcado
    if (notes.stop === 'limit' || notes.stop === 'stuck') return { status: 'partial', reason: notes.stop, notes };
    return { status: 'done', reason: '', notes };
  }

  private waitAck(file: string, timeoutMs: number): Promise<boolean> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.acks.delete(file);
        resolve(false);
      }, timeoutMs);
      this.acks.set(file, (ok: boolean) => {
        clearTimeout(timer);
        this.acks.delete(file);
        resolve(ok);
      });
    });
  }

  private async sendMedia(index: number, file: string, blob: Blob): Promise<boolean> {
    if (!this.port) return false;
    const ack = this.waitAck(file, 120000);
    let seq = 0;
    for (let off = 0; ; off += MEDIA_CHUNK) {
      const part = blob.slice(off, Math.min(blob.size, off + MEDIA_CHUNK));
      const b64 = await blobToBase64(part);
      const last = off + MEDIA_CHUNK >= blob.size;
      this.post({ t: 'media', index, file, mime: blob.type || 'application/octet-stream', seq: seq++, last, b64 });
      if (last) break;
      if (this.cancelled) {
        this.post({ t: 'media-failed', index, file });
        return false;
      }
    }
    return ack;
  }

  // ─── Contatos de uma conversa ───

  private async exportContacts(index: number, chat: ChatSummary, _req: ContactsRequest): Promise<ChatResult> {
    const opened = await this.openChat(chat);
    if (opened !== 'ok') return { status: opened === 'unread' ? 'skipped' : 'error', reason: opened, notes: emptyNotes() };
    this.progress(index, 'info', 0);
    const panel = await this.openInfoPanel(chat.title);
    if (!panel) throw new A.InterfaceChanged('dados-do-contato');
    const contacts: RawContact[] = [];
    const info = A.membersInfo(panel);
    let kind: ChatKind = 'individual';
    if (info.heading) {
      kind = 'group';
      const members = new Map<string, A.MemberRow>();
      const add = (rows: { member: A.MemberRow }[]) => {
        for (const { member } of rows) {
          if (member.self) continue;
          const k = member.phone ? `t:${member.phone}` : `n:${A.fold(member.name)}`;
          const prev = members.get(k);
          members.set(k, prev ? { ...prev, admin: prev.admin || member.admin } : member);
        }
      };
      add(A.readMemberRows(panel, info.heading));
      if (info.viewAll && info.count > members.size) {
        A.clickLikeUser(info.viewAll);
        const dialog = await waitFor(() => A.openDialog(), 5000);
        if (dialog) {
          await this.scrollCollect(dialog, () => add(A.readMemberRows(dialog)), index, () => members.size);
          const close = A.closeButtonIn(dialog);
          if (close) close.click();
          else dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
          await sleep(300);
        }
      }
      for (const m of members.values()) {
        contacts.push({ name: m.name, phone: m.phone, source: chat.title, sourceKind: 'group', role: m.admin ? 'admin' : 'member' });
      }
    } else {
      const phone = A.phoneInPanel(panel) || (looksLikePhone(chat.title) ? normalizePhone(chat.title) : '');
      contacts.push({ name: looksLikePhone(chat.title) ? '' : chat.title, phone, source: chat.title, sourceKind: 'individual', role: '' });
    }
    const close = A.closeButtonIn(panel);
    if (close) close.click();
    await sleep(250);
    this.post({ t: 'chat-meta', index, kind, phone: kind === 'individual' ? contacts[0]?.phone || '' : '' });
    this.post({ t: 'contacts', index, contacts });
    this.progress(index, 'info', contacts.length);
    if (this.cancelled) return { status: contacts.length ? 'partial' : 'error', reason: 'cancelled', notes: emptyNotes() };
    return { status: 'done', reason: '', notes: emptyNotes() };
  }

  private async openInfoPanel(title: string): Promise<HTMLElement | null> {
    const existing = A.infoPanel(title);
    if (existing) return existing;
    const titleEl = A.headerTitleElement();
    const header = A.q('header');
    const target = (titleEl && ((titleEl.closest('[role="button"]') as HTMLElement) || titleEl)) || header;
    if (!target) return null;
    A.clickLikeUser(target);
    return waitFor(() => A.infoPanel(title), 6000);
  }

  /** Rola uma lista (ex.: todos os membros) até o fim, lendo a cada passo. */
  private async scrollCollect(root: HTMLElement, read: () => void, index: number, count: () => number): Promise<void> {
    const scroller = [root, ...root.querySelectorAll<HTMLElement>('*')].find((el) => {
      const s = getComputedStyle(el);
      return /(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 4;
    });
    read();
    if (!scroller) return;
    let atEnd = 0;
    for (let step = 0; step < 2000 && !this.cancelled; step++) {
      scroller.scrollTop += Math.max(80, Math.floor(scroller.clientHeight * 0.8));
      await this.pause(Math.min(this.pace.step, 500));
      read();
      this.progress(index, 'members', count());
      if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2 && ++atEnd >= 2) break;
    }
  }
}

/** Fração das mensagens de texto sem data (só a partir de `min` mensagens de texto; antes disso, 0). */
function undatedTextRatio(all: RawItem[], opts: { now: Date; langHint: string }, min: number): number {
  const texts = all.filter((i) => i.kind === 'msg' && i.type === 'text');
  if (texts.length < min) return 0;
  const keys = new Set(texts.map((i) => i.key));
  const tl = buildTimeline(all, { ...opts, from: null, to: null });
  const undated = tl.messages.filter((m) => keys.has(m.key) && !m.date).length;
  return undated / texts.length;
}

/** Data local para nome de arquivo: 2026-12-07_14-05-09. */
function fileStamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

function emptyNotes(): ChatNotes {
  return { unrendered: 0, olderLoads: 0, stop: '', scrolls: 0 };
}

/**
 * Posição de cada item na conversa. A primeira leitura numera 0..n-1; itens novos
 * acima do primeiro conhecido ganham números menores, abaixo do último, maiores, e
 * no meio de dois conhecidos, frações entre eles.
 */
export function assignOrders(keys: string[], orders: Map<string, number>): void {
  const known: number[] = [];
  keys.forEach((k, i) => {
    if (orders.has(k)) known.push(i);
  });
  if (!known.length) {
    let base = 0;
    if (orders.size) base = Math.min(...orders.values()) - keys.length - 1;
    keys.forEach((k, i) => orders.set(k, base + i));
    return;
  }
  const first = known[0];
  const firstOrder = orders.get(keys[first])!;
  for (let j = first - 1, d = 1; j >= 0; j--, d++) orders.set(keys[j], firstOrder - d);
  for (let a = 0; a < known.length - 1; a++) {
    const i1 = known[a];
    const i2 = known[a + 1];
    if (i2 - i1 <= 1) continue;
    const o1 = orders.get(keys[i1])!;
    const o2 = orders.get(keys[i2])!;
    const step = (o2 - o1) / (i2 - i1);
    for (let j = i1 + 1; j < i2; j++) orders.set(keys[j], o1 + step * (j - i1));
  }
  const last = known[known.length - 1];
  const lastOrder = orders.get(keys[last])!;
  for (let j = last + 1, d = 1; j < keys.length; j++, d++) orders.set(keys[j], lastOrder + d);
}
