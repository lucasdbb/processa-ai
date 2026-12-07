// Leitor: lista as conversas, abre uma por vez, rola o histórico em ritmo humano e
// manda o que leu ao documento offscreen, que monta o .zip.
//
// Só leitura: clica apenas na conversa (para abri-la), no cabeçalho (para ver os
// dados do contato/grupo), em "Ver todos" da lista de membros e em "Ler mais" de
// mensagens longas. Nunca escreve, envia, apaga ou marca nada. Conversas com
// mensagens não lidas são puladas: abri-las marcaria as mensagens como lidas.

import * as A from './adapter';
import { blobToBase64, fetchBlob, imageFromElement, MAX_MEDIA_BYTES } from './media';
import { showBanner, hideBanner } from './banner';
import { labelsFor } from '../export/labels';
import { extensionFor } from '../export/names';
import { buildTimeline, reachedBefore } from '../export/timeline';
import { jitter, PACES, type Pace } from '../shared/pace';
import { PORT_PREFIX, type ChatNotes, type CsToOff, type OffToCs } from '../shared/protocol';
import { looksLikePhone, normalizePhone } from '../shared/parse';
import type {
  ChatKind, ChatsRequest, ChatSummary, ContactsRequest, EndReason, ExportRequest, MessageType, RawContact, RawItem, RawMedia,
} from '../shared/types';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const MAX_SCROLLS = 20000;
const MEDIA_CHUNK = 768 * 1024;

const MEDIA_SLUG: Record<'pt-BR' | 'en', Partial<Record<MessageType, string>>> = {
  'pt-BR': { image: 'imagem', video: 'video', gif: 'gif', audio: 'audio', voice: 'voz', sticker: 'figurinha', document: 'documento' },
  en: { image: 'image', video: 'video', gif: 'gif', audio: 'audio', voice: 'voice', sticker: 'sticker', document: 'document' },
};

type ChatResult = { status: 'done' | 'partial' | 'skipped' | 'error'; reason: string; notes: ChatNotes };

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
  private acks = new Map<string, () => void>();
  private pace: Pace = PACES.normal;
  private hiddenSince = 0;

  // ─── Lista de conversas ───

  async listChats(): Promise<ChatSummary[]> {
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
    const dup = new Map<string, number>();
    return rows.map((r) => {
      const n = dup.get(r.title) || 0;
      dup.set(r.title, n + 1);
      const kind: ChatKind = r.groupHint ? 'group' : looksLikePhone(r.title) ? 'individual' : 'unknown';
      return { key: `${r.title}#${n}`, title: r.title, dupIndex: n, unread: r.unread, kind, lastActivity: r.time };
    });
  }

  /** Acha a linha da conversa (rolando a lista, que só desenha o que está perto da tela). */
  private async locateRow(chat: Pick<ChatSummary, 'title' | 'dupIndex'>): Promise<A.RowInfo | null> {
    const scroller = A.chatListScroller();
    if (!scroller) throw new A.InterfaceChanged('lista-de-conversas');
    const found = (): A.RowInfo | null => {
      const same = A.readRows().filter((r) => A.fold(r.title) === A.fold(chat.title));
      return same.find((r) => {
        const k = Math.round(r.offset / 8);
        if (!offsets.has(k)) offsets.set(k, offsets.size);
        return offsets.get(k) === chat.dupIndex;
      }) || null;
    };
    const offsets = new Map<number, number>();
    scroller.scrollTop = 0;
    await sleep(200);
    for (let step = 0; step < 600; step++) {
      const row = found();
      if (row) return row;
      if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2) return null;
      scroller.scrollTop += Math.max(120, Math.floor(scroller.clientHeight * 0.8));
      await sleep(160);
    }
    return null;
  }

  /** Abre a conversa. Recusa se ela tiver mensagens não lidas. */
  private async openChat(chat: Pick<ChatSummary, 'title' | 'dupIndex'>): Promise<'ok' | 'unread' | 'not-found' | 'not-opened'> {
    const row = await this.locateRow(chat);
    if (!row) return 'not-found';
    row.el.scrollIntoView({ block: 'center' });
    await sleep(200);
    // confere de novo: pode ter chegado mensagem enquanto a lista rolava
    const fresh = A.readRows().find((r) => r.el === row.el) || row;
    if (fresh.unread) return 'unread';
    if (A.fold(A.openChatTitle()) === A.fold(chat.title) && chat.dupIndex === 0) return 'ok';
    A.clickLikeUser(row.el);
    const ok = await waitFor(() => A.fold(A.openChatTitle()) === A.fold(chat.title), 8000);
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
    const port = chrome.runtime.connect({ name: PORT_PREFIX + jobId });
    this.port = port;
    port.onMessage.addListener((msg: OffToCs) => {
      if (msg.t === 'media-ok') this.acks.get(msg.file)?.();
      if (msg.t === 'abort') this.cancelled = true;
    });
    port.onDisconnect.addListener(() => {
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
        try {
          const res = request.kind === 'chats'
            ? await this.exportChat(i, request.chats[i], request)
            : await this.exportContacts(i, request.chats[i], request);
          this.post({ t: 'chat-end', index: i, ...res });
        } catch (err) {
          if (err instanceof A.InterfaceChanged) {
            this.post({ t: 'chat-end', index: i, status: 'error', reason: 'interface-changed', notes: emptyNotes() });
            endReason = 'interface-changed';
            detail = err.part;
            break;
          }
          this.post({ t: 'chat-end', index: i, status: 'error', reason: 'error', notes: emptyNotes() });
          detail = String((err as Error)?.message || err).slice(0, 200);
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
    const now = A.openChatTitle();
    if (initialTitle) {
      if (A.fold(now) !== A.fold(initialTitle)) {
        const row = await this.locateRow({ title: initialTitle, dupIndex: 0 });
        if (row && !row.unread) A.clickLikeUser(row.el);
      }
    } else if (now) {
      // nenhuma conversa estava aberta: fecha a última, para mensagens novas nela não
      // serem marcadas como lidas enquanto ninguém olha
      const target = document.activeElement instanceof HTMLElement ? document.activeElement : document.body;
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
    }
    const scroller = A.chatListScroller();
    if (scroller) scroller.scrollTop = 0;
  }

  // ─── Uma conversa ───

  private async exportChat(index: number, chat: ChatSummary, req: ChatsRequest): Promise<ChatResult> {
    const opened = await this.openChat(chat);
    if (opened !== 'ok') return { status: opened === 'unread' ? 'skipped' : 'error', reason: opened, notes: emptyNotes() };
    if (!A.q('main')) throw new A.InterfaceChanged('conversa');
    const first = await waitFor(() => A.units().length > 0, 5000);
    if (!first) throw new A.InterfaceChanged('mensagens');
    // linhas com hora mas sem a marca de mensagem: diz isso, antes de procurar a rolagem
    if (A.rowsLookLikeMessages(A.units())) throw new A.InterfaceChanged('mensagens');
    const box = A.messageScroller();
    if (!box) throw new A.InterfaceChanged('rolagem');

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
        return ok ? { status: 'saved', file, mime: blob.type, bytes: blob.size, name: ref.name || undefined } : { status: 'unavailable', reason: 'transfer-failed' };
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
          batch.push({ key: m.key, order, kind: m.info.kind, fromMe: false, author: '', time: '', prePlain: '', text: m.info.text, type: m.info.kind === 'system' ? 'system' : 'text', quoted: '' });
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
        batch.push(item);
        sent.add(m.key);
        dataIds.push(m.key);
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
    box.scrollTop = box.scrollHeight;
    await this.pause(this.pace.step);
    let staleTop = 0;
    for (;;) {
      if (this.cancelled) {
        notes.stop = 'cancelled';
        break;
      }
      await this.waitVisible(index);
      await scan();
      this.progress(index, 'reading', sent.size);
      // datas sumiram da tela (sem data-pre-plain-text e sem separadores): para logo,
      // em vez de ler a conversa inteira para exportar mensagens sem data
      if (scans % 5 === 0 && all.length >= 40) {
        const early = buildTimeline(all, { ...opts, from: null, to: null });
        const n = early.messages.filter((m) => m.kind === 'msg').length;
        if (n >= 40 && early.undated / n > 0.8) throw new A.InterfaceChanged('datas-das-mensagens');
      }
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
          continue;
        }
        if (A.isLoadingOlder()) continue;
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

    // conferência de qualidade: muitas mensagens sem data = a tela mudou de formato
    const tl = buildTimeline(all, { ...opts, from: null, to: null });
    const msgs = tl.messages.filter((m) => m.kind === 'msg').length;
    if (msgs >= 20 && tl.undated / msgs > 0.5) throw new A.InterfaceChanged('datas-das-mensagens');

    if (this.cancelled) return { status: all.length ? 'partial' : 'error', reason: 'cancelled', notes };
    return { status: 'done', reason: '', notes };
  }

  private waitAck(file: string, timeoutMs: number): Promise<boolean> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.acks.delete(file);
        resolve(false);
      }, timeoutMs);
      this.acks.set(file, () => {
        clearTimeout(timer);
        this.acks.delete(file);
        resolve(true);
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
