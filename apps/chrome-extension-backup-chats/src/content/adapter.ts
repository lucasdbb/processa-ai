// ADAPTER DO WHATSAPP WEB — o único lugar com seletores e regras da tela do WhatsApp.
//
// O WhatsApp Web muda com frequência. Quando mudar, este é o arquivo a atualizar:
// cada parte da tela tem uma lista de seletores, em ordem de preferência, e as
// funções abaixo só usam essas listas. Se nenhuma opção de uma parte essencial for
// encontrada, a leitura para com "interface mudou" (InterfaceChanged), em vez de
// exportar dados incompletos.
//
// Origem de cada seletor (ver README, "Como atualizar o adapter"):
//   [código]  conferido no código de produção do WhatsApp Web baixado em 07/12/2026
//             (página pública, sem login): copyable-text, data-pre-plain-text,
//             data-plain-text, selectable-text (classe e data-testid), #app,
//             data-testid wa-web-loading-screen e link-device-qr-code.
//   [ana-crm] estrutura de nov/2026 usada pela extensão ANA CRM deste repositório,
//             não conferida numa conta real nesta versão.
//   [reserva] alternativas genéricas (atributos de acessibilidade, estrutura antiga).

import { looksLikeDivider, looksLikePhone, normalizePhone, parseTime } from '../shared/parse';
import type { ChatKind, MessageType, RawItem } from '../shared/types';

export const ADAPTER_VERSION = '2026.12.1';

export const SEL = {
  app: ['#app'], // [código]
  loading: ['[data-testid="wa-web-loading-screen"]', '[data-testid="wa-web-startup-splash-logo"]', 'progress'], // [código] [reserva]
  loggedOut: ['[data-testid="link-device-qr-code"]', 'canvas[aria-label*="QR" i]', 'canvas[aria-label*="scan" i]', '[data-ref] canvas'], // [código] [reserva]
  chatList: ['#pane-side', '[aria-label="Lista de conversas"]', '[aria-label="Chat list"]', '[data-testid="chat-list"]'], // [ana-crm] [reserva]
  chatRow: ['[role="row"]', '[role="listitem"]', '[data-testid="cell-frame-container"]'], // [ana-crm] [reserva]
  rowTitle: ['span[title]', '[data-testid="cell-frame-title"]', '[dir="auto"]'], // [ana-crm] [reserva]
  rowUnread: [
    '[aria-label*="não lida" i]', '[aria-label*="não lidas" i]', '[aria-label*="unread" i]', '[aria-label*="no leído" i]',
    '[data-testid="icon-unread-count"]', '[data-icon="unread-count"]',
  ], // [reserva]
  main: ['#main', '[data-testid="conversation-panel-wrapper"]'], // [ana-crm] [reserva]
  header: ['#main header', '[data-testid="conversation-header"]'], // [ana-crm] [reserva]
  headerTitle: ['[data-testid="conversation-info-header-chat-title"]', 'header span[dir="auto"][title]', 'header span[title]', 'header span[dir="auto"]'], // [ana-crm] [reserva]
  messageRow: ['[role="row"]'], // [ana-crm]
  messageNode: ['[data-id]'], // [ana-crm]
  prePlain: ['[data-pre-plain-text]'], // [código]
  text: ['.selectable-text', '[data-testid~="selectable-text"]'], // [código]
  quoted: ['[data-testid="quoted-message"]', '.quoted-mention', '[aria-label*="citada" i]', '[aria-label*="quoted" i]'], // [ana-crm]
  outgoing: ['.message-out'], // [ana-crm] (estrutura antiga)
  incoming: ['.message-in'], // [ana-crm] (estrutura antiga)
  outgoingMarks: [
    '[data-testid="tail-out"]', '[data-testid="msg-meta"][role="button"]', '[data-icon^="msg-check"]',
    '[data-icon^="msg-dblcheck"]', '[data-icon="msg-time"]',
  ], // [ana-crm]
  author: ['[data-testid="author"]'], // [ana-crm]
  readMore: ['[role="button"]', 'button'], // [ana-crm], filtrado pelo texto "Ler mais"/"Read more"
  emoji: ['img.emoji', 'img[data-plain-text]', 'img[alt][draggable="false"]'], // [código] (data-plain-text) [reserva]
  avatar: ['[data-testid*="avatar" i]', '[data-testid*="profile" i]', '[aria-label*="foto do perfil" i]', '[aria-label*="profile photo" i]'], // [reserva]
  loadingOlder: ['[data-testid="loading-older-messages"]', '[aria-label*="Carregando mensagens" i]', '[aria-label*="Loading messages" i]'], // [reserva]
  closeButton: ['[aria-label="Fechar"]', '[aria-label="Close"]', '[aria-label="Cerrar"]', '[data-icon="x"]', '[data-icon="close"]', '[data-icon="x-alt"]'], // [ana-crm]
  dialog: ['[role="dialog"]', '[data-animate-modal-popup="true"]'], // [reserva]
} as const;

export type SelName = keyof typeof SEL;

export class InterfaceChanged extends Error {
  constructor(public part: string) {
    super(`interface-changed:${part}`);
  }
}

/** Qual opção de cada parte funcionou por último (vai para o diagnóstico). */
export const hits: Partial<Record<SelName, string>> = {};

export function q(name: SelName, root: ParentNode = document): HTMLElement | null {
  for (const sel of SEL[name]) {
    const el = root.querySelector<HTMLElement>(sel);
    if (el) {
      hits[name] = sel;
      return el;
    }
  }
  return null;
}

export function qa(name: SelName, root: ParentNode = document): HTMLElement[] {
  for (const sel of SEL[name]) {
    const list = [...root.querySelectorAll<HTMLElement>(sel)];
    if (list.length) {
      hits[name] = sel;
      return list;
    }
  }
  return [];
}

function matchesAny(el: Element, name: SelName): boolean {
  return SEL[name].some((sel) => el.matches(sel));
}

/** Tira marcas invisíveis de direção de texto que o WhatsApp põe em nomes e números. */
export function clean(text: string | null | undefined): string {
  return String(text || '').replace(/[‎‏‪-‮⁦-⁩]/g, '').replace(/\s+/g, ' ').trim();
}

export const fold = (s: string) => clean(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// ─── Estado da página ───

export type PageState = 'ready' | 'logged-out' | 'loading' | 'interface-changed';

export function pageState(): { state: PageState; missing: string[] } {
  if (q('loggedOut')) return { state: 'logged-out', missing: [] };
  if (q('chatList')) return { state: 'ready', missing: [] };
  if (!q('app') && document.readyState !== 'complete') return { state: 'loading', missing: [] };
  if (q('loading')) return { state: 'loading', missing: [] };
  // Página carregada há algum tempo, sem QR code e sem lista: a interface mudou.
  if (performance.now() > 25000) return { state: 'interface-changed', missing: ['lista-de-conversas'] };
  return { state: 'loading', missing: [] };
}

// ─── Lista de conversas ───

export interface RowInfo {
  el: HTMLElement;
  title: string;
  unread: boolean;
  time: string;
  /** Posição vertical dentro da lista inteira (estável enquanto a lista não reordena). */
  offset: number;
  groupHint: boolean;
}

export function chatListScroller(): HTMLElement | null {
  const list = q('chatList');
  if (!list) return null;
  if (list.scrollHeight > list.clientHeight + 4) return list;
  // o elemento rolável pode ser um filho
  for (const el of list.querySelectorAll<HTMLElement>('*')) {
    const style = getComputedStyle(el);
    if (/(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 4) return el;
  }
  return list;
}

const DAYISH = /^(\d{1,2}[:.]\d{2}(\s?[ap]\.?m\.?)?|hoje|ontem|today|yesterday|\d{1,2}\/\d{1,2}\/\d{2,4}|[a-zà-ú-]+-feira|s[áa]bado|domingo|monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/i;

export function readRows(): RowInfo[] {
  const list = q('chatList');
  if (!list) return [];
  const scroller = chatListScroller() || list;
  const top = scroller.getBoundingClientRect().top - scroller.scrollTop;
  const out: RowInfo[] = [];
  const rowSel = SEL.chatRow.join(',');
  for (const el of qa('chatRow', list)) {
    // linhas aninhadas (row dentro de row) contam uma vez só: vale a de fora
    const outer = el.parentElement ? el.parentElement.closest(rowSel) : null;
    if (outer && list.contains(outer)) continue;
    const titleEl = rowTitleElement(el);
    const title = titleEl ? clean(titleEl.getAttribute('title') || titleEl.textContent) : '';
    if (!title) continue;
    const unread = SEL.rowUnread.some((sel) => el.querySelector(sel));
    const time = [...el.querySelectorAll('span, div')]
      .filter((n) => n.children.length === 0)
      .map((n) => clean(n.textContent))
      .find((t) => t !== title && DAYISH.test(t)) || '';
    const rect = el.getBoundingClientRect();
    out.push({
      el,
      title,
      unread,
      time,
      offset: Math.round(rect.top - top),
      groupHint: Boolean(el.querySelector('[data-icon*="default-group" i], [data-icon*="group" i]')),
    });
  }
  return out.sort((a, b) => a.offset - b.offset);
}

function rowTitleElement(row: HTMLElement): HTMLElement | null {
  for (const sel of SEL.rowTitle) {
    const found = [...row.querySelectorAll<HTMLElement>(sel)].find((el) => clean(el.getAttribute('title') || el.textContent));
    if (found) return found;
  }
  return null;
}

/**
 * Onde clicar para abrir uma conversa da lista: o nome dentro da linha. O WhatsApp
 * escuta o clique num elemento interno; um clique na linha de fora não chega até ele
 * (os eventos sobem, não descem). Conferido numa extensão de exportação mantida em
 * set/2026 (whatsapp-chat-downloader, content.js, clickChatItem).
 */
export function rowTarget(row: HTMLElement): HTMLElement {
  return rowTitleElement(row) || row.querySelector<HTMLElement>('[role="gridcell"], [tabindex]') || row;
}

/** Abre a conversa como um clique do usuário (o WhatsApp escuta mousedown em algumas versões). */
export function clickLikeUser(el: HTMLElement): void {
  const target = (el.querySelector<HTMLElement>('[role="gridcell"], [tabindex]') || el);
  const opts = { bubbles: true, cancelable: true, composed: true, view: window };
  target.dispatchEvent(new PointerEvent('pointerdown', opts));
  target.dispatchEvent(new MouseEvent('mousedown', opts));
  target.dispatchEvent(new PointerEvent('pointerup', opts));
  target.dispatchEvent(new MouseEvent('mouseup', opts));
  target.dispatchEvent(new MouseEvent('click', opts));
}

// ─── Conversa aberta ───

export function openChatTitle(): string {
  const main = q('main');
  if (!main) return '';
  const el = q('headerTitle', main) || q('headerTitle');
  return el ? clean(el.getAttribute('title') || el.textContent) : '';
}

export function headerTitleElement(): HTMLElement | null {
  const main = q('main');
  return main ? q('headerTitle', main) : null;
}

/** Elemento que rola a lista de mensagens (o ancestral rolável das mensagens). */
export function messageScroller(): HTMLElement | null {
  const main = q('main');
  if (!main) return null;
  const node = qa('messageNode', main)[0];
  let el = node ? node.parentElement : null;
  while (el && el !== main.parentElement) {
    const style = getComputedStyle(el);
    if (/(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 4) return el;
    el = el.parentElement;
  }
  // conversa curta (sem rolagem): qualquer área rolável do painel
  for (const cand of main.querySelectorAll<HTMLElement>('*')) {
    const style = getComputedStyle(cand);
    if (/(auto|scroll)/.test(style.overflowY) && cand.querySelector(SEL.messageNode.join(','))) return cand;
  }
  return null;
}

export function isLoadingOlder(): boolean {
  const main = q('main');
  return Boolean(main && SEL.loadingOlder.some((sel) => main.querySelector(sel)));
}

/** Identificador de mensagem plausível em data-id (formato antigo "true_<jid>_<id>" ou só o ID). */
export function isMessageId(value: string | null): boolean {
  const v = String(value || '');
  return v.length >= 8 && !/\s/.test(v);
}

export interface Unit {
  /** Linha (role="row") ou o próprio nó da mensagem. */
  row: HTMLElement;
  node: HTMLElement | null;
}

/** Linhas da conversa em ordem de tela: mensagens, separadores de dia e avisos. */
export function units(): Unit[] {
  const main = q('main');
  if (!main) return [];
  const rows = qa('messageRow', main).filter((r) => !r.closest('header') && !r.parentElement?.closest(SEL.messageRow.join(',')));
  if (rows.length) {
    return rows.map((row) => {
      const node = row.matches('[data-id]') ? row : row.querySelector<HTMLElement>('[data-id]');
      return { row, node: node && isMessageId(node.getAttribute('data-id')) ? node : null };
    });
  }
  return qa('messageNode', main)
    .filter((n) => isMessageId(n.getAttribute('data-id')) && !n.parentElement?.closest('[data-id]'))
    .map((node) => ({ row: node, node }));
}

const UNREAD_DIVIDER = /mensage(m|ns) n[ãa]o lidas?|unread messages?|mensajes? no le[ií]dos?/i;
const DELETED = /^(esta mensagem foi apagada|voc[êe] apagou esta mensagem|mensagem apagada|this message was deleted|you deleted this message|se elimin[óo] este mensaje|eliminaste este mensaje)\.?$/i;
const READ_MORE = /^(ler mais|read more|leer m[áa]s|mostrar mais)$/i;
const TIME_ONLY = /^\s*\d{1,2}[:.]\d{2}(\s*[ap]\.?\s?m\.?)?\s*$/i;
const MEDIA_GONE = /(n[ãa]o est[áa] mais dispon[íi]vel|expirou|no longer available|expired|ya no est[áa] disponible)/i;

/** Texto de um nó, com emojis (imagens) trocados pelo caractere e quebras de linha. */
export function readText(root: Node): string {
  let out = '';
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      out += node.nodeValue || '';
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    if (node.tagName === 'BR') {
      out += '\n';
      return;
    }
    if (node.tagName === 'IMG') {
      out += node.getAttribute('data-plain-text') || node.getAttribute('alt') || '';
      return;
    }
    if (matchesAny(node, 'readMore') && READ_MORE.test(clean(node.textContent))) return;
    node.childNodes.forEach(walk);
  };
  walk(root);
  return out.replace(/[‎‏‪-‮⁦-⁩]/g, '').replace(/\n{3,}/g, '\n\n').trim();
}

/** Clica em "Ler mais" das mensagens longas que estiverem na tela. */
export function expandReadMore(root: ParentNode): number {
  let n = 0;
  for (const btn of root.querySelectorAll<HTMLElement>(SEL.readMore.join(','))) {
    if (READ_MORE.test(clean(btn.textContent))) {
      btn.click();
      n++;
    }
  }
  return n;
}

export interface MediaRef {
  type: MessageType;
  /** URL que a própria tela usa (blob: ou data:) — '' quando não há arquivo carregado. */
  url: string;
  /** true quando só há miniatura borrada (data:) */
  thumbnail: boolean;
  gone: boolean;
  name: string;
}

export interface ParsedMessage {
  rendered: boolean;
  item: Omit<RawItem, 'order'>;
  mediaRef: MediaRef | null;
  groupSignal: boolean;
}

function outsideQuoted(quotedEls: HTMLElement[]) {
  return (el: Element) => !quotedEls.some((qEl) => qEl.contains(el));
}

function attr(el: Element, name: string): string {
  return (el.getAttribute(name) || '').toLowerCase();
}

function iconSignals(bubble: HTMLElement, keep: (el: Element) => boolean): string {
  return [...bubble.querySelectorAll('[data-icon], [data-testid]')]
    .filter(keep)
    .map((el) => `${attr(el, 'data-icon')} ${attr(el, 'data-testid')}`)
    .join(' ');
}

function detectMedia(bubble: HTMLElement, keep: (el: Element) => boolean, text: string): MediaRef | null {
  const signals = iconSignals(bubble, keep);
  const leafTexts = [...bubble.querySelectorAll('span, div')].filter((el) => el.children.length === 0 && keep(el)).map((el) => clean(el.textContent));
  const gone = leafTexts.some((t) => MEDIA_GONE.test(t));
  const video = [...bubble.querySelectorAll('video')].find(keep);
  const audio = [...bubble.querySelectorAll('audio')].find(keep);
  const imgs = [...bubble.querySelectorAll('img')].filter((img) => keep(img)
    && !matchesAny(img, 'emoji')
    && !SEL.avatar.some((sel) => img.closest(sel))
    && !img.closest(SEL.quoted.join(',')));
  const img = imgs.find((i) => /^(blob:|data:)/.test(i.getAttribute('src') || '') && (i.width >= 40 || i.naturalWidth >= 40 || !i.complete));
  const docName = leafTexts.find((t) => /\.[a-z0-9]{2,5}$/i.test(t) && !/\s{2,}/.test(t) && t.length < 120) || '';

  if (/sticker|figurinha/.test(signals) || (img && /sticker|figurinha/i.test(img.getAttribute('alt') || ''))) {
    return { type: 'sticker', url: img ? img.src : '', thumbnail: false, gone, name: '' };
  }
  if (video || /video|gif/.test(signals)) {
    const isGif = /gif/.test(signals);
    const src = video && /^blob:/.test(video.currentSrc || video.src) ? video.currentSrc || video.src : '';
    return { type: isGif ? 'gif' : 'video', url: src, thumbnail: !src && Boolean(img), gone, name: '' };
  }
  if (audio || /audio|ptt|voice/.test(signals)) {
    const src = audio && /^blob:/.test(audio.currentSrc || audio.src) ? audio.currentSrc || audio.src : '';
    return { type: /ptt|voice/.test(signals) ? 'voice' : 'audio', url: src, thumbnail: false, gone, name: '' };
  }
  if (/document|doc-|pdf/.test(signals)) {
    return { type: 'document', url: '', thumbnail: false, gone, name: docName };
  }
  if (/location|map-pin|live-location/.test(signals) || bubble.querySelector('a[href*="maps.google"], a[href*="google.com/maps"]')) {
    return { type: 'location', url: '', thumbnail: false, gone: false, name: '' };
  }
  if (/vcard|contact-card/.test(signals)) return { type: 'contact', url: '', thumbnail: false, gone: false, name: '' };
  if (/poll/.test(signals)) return { type: 'poll', url: '', thumbnail: false, gone: false, name: '' };
  if (img) {
    const src = img.getAttribute('src') || '';
    return { type: 'image', url: src, thumbnail: src.startsWith('data:'), gone, name: '' };
  }
  if (/image|media-image|photo/.test(signals) || (gone && !text)) {
    return { type: 'image', url: '', thumbnail: false, gone, name: '' };
  }
  return null;
}

/** Lê uma mensagem da tela. Não clica em nada. */
export function parseMessage(node: HTMLElement): ParsedMessage {
  const key = node.getAttribute('data-id') || '';
  const quotedEls = qa('quoted', node);
  const keep = outsideQuoted(quotedEls);

  const preEl = [...node.querySelectorAll('[data-pre-plain-text]')].find(keep) as HTMLElement | undefined;
  const prePlain = preEl ? preEl.getAttribute('data-pre-plain-text') || '' : '';
  const textEl = [...node.querySelectorAll<HTMLElement>(SEL.text.join(','))].find(keep);
  let text = textEl ? readText(textEl) : '';
  // citação: autor e texto em linhas separadas
  const quoted = quotedEls.length ? textLeaves(quotedEls[0]).join('\n').slice(0, 500) : '';

  let fromMe: boolean;
  if (/^true_/.test(key)) fromMe = true;
  else if (/^false_/.test(key)) fromMe = false;
  else if (node.closest(SEL.outgoing.join(',')) || node.querySelector(SEL.outgoing.join(','))) fromMe = true;
  else if (node.closest(SEL.incoming.join(',')) || node.querySelector(SEL.incoming.join(','))) fromMe = false;
  else fromMe = SEL.outgoingMarks.some((sel) => [...node.querySelectorAll(sel)].some(keep));

  const authorEl = [...node.querySelectorAll<HTMLElement>(SEL.author.join(','))].find(keep);
  const author = authorEl ? clean(authorEl.textContent) : '';

  // hora: a do data-pre-plain-text ou a menor folha "14:05" fora da citação
  let time = '';
  if (!prePlain) {
    const times = [...node.querySelectorAll('span, div')]
      .filter((el) => el.children.length === 0 && keep(el))
      .map((el) => clean(el.textContent))
      .filter((t) => TIME_ONLY.test(t));
    time = times.length ? times[times.length - 1] : '';
  }

  const allText = clean(node.textContent);
  const deleted = DELETED.test(text || allText.replace(TIME_ONLY, '').trim()) || Boolean(node.querySelector('[data-icon*="recalled"]'));
  const mediaRef = deleted ? null : detectMedia(node, keep, text);
  let type: MessageType = deleted ? 'deleted' : mediaRef ? mediaRef.type : 'text';
  if (deleted) text = '';
  if (!text && !mediaRef && !deleted && !prePlain && !time) type = 'unknown';

  const rendered = Boolean(prePlain || text || mediaRef || deleted || time || allText);
  const groupSignal = Boolean(authorEl) || /@g\.us/.test(key);

  return {
    rendered,
    groupSignal,
    mediaRef,
    item: {
      key,
      kind: 'msg',
      fromMe,
      author,
      time,
      prePlain,
      text,
      type,
      quoted,
    },
  };
}

/** Linha sem data-id: separador de dia, aviso do sistema ou o aviso de "não lidas" (ignorado). */
export function parseRowWithoutId(row: HTMLElement, now: Date): { kind: 'divider' | 'system'; text: string } | null {
  const text = clean(readText(row));
  if (!text || UNREAD_DIVIDER.test(text)) return null;
  if (text.length <= 40 && looksLikeDivider(text, now)) return { kind: 'divider', text };
  return { kind: 'system', text: text.slice(0, 2000) };
}

/** Tipo da conversa pelo que a tela mostra. */
export function kindFromSignals(title: string, groupSignal: boolean, dataIds: string[], incoming = 0): ChatKind {
  if (groupSignal || dataIds.some((id) => /@g\.us/.test(id))) return 'group';
  if (dataIds.some((id) => /@(c\.us|lid|s\.whatsapp\.net)/.test(id)) || looksLikePhone(title)) return 'individual';
  // em grupo, mensagens recebidas mostram o nome de quem enviou; sem nenhum nome em
  // várias mensagens recebidas, é conversa individual
  if (incoming >= 2) return 'individual';
  return 'unknown';
}

/** Telefone pelo data-id no formato antigo ("false_5511...@c.us_ID"). */
export function phoneFromDataIds(dataIds: string[]): string {
  for (const id of dataIds) {
    const m = /_(\d{8,15})@c\.us_/.exec(id);
    if (m) return m[1];
  }
  return '';
}

// ─── Painéis "Dados do contato" e "Dados do grupo" ───

const OUTSIDE = '#main, #pane-side, #side';
const MEMBERS_HEADING = /^(\d[\d.,]*)\s+(membros|participantes|members|participants|miembros)$/i;
const VIEW_ALL = /^(ver todos|ver tudo|view all|see all|ver todo)/i;
const ADMIN = /^(admin(istrador)?( do grupo)?|group admin|admin del grupo)$/i;
const SELF = /^(voc[êe]|you|t[úu])$/i;

const PROFILE_HINT = /\+\d[\d\s().-]{7,}|\b\d[\d.,]*\s+(membros|participantes|members|participants|miembros)\b/i;

/**
 * Painel aberto ("Dados do contato"/"Dados do grupo"): parte do título exibido fora
 * da conversa e da lista e sobe até o maior bloco que ainda não inclui a conversa
 * nem a lista (a coluna do painel inteira). Só vale se o bloco mostrar telefone ou
 * membros.
 */
export function infoPanel(title: string): HTMLElement | null {
  const wanted = fold(title);
  if (!wanted) return null;
  const leaves = [...document.querySelectorAll<HTMLElement>('span, div, h1, h2')]
    .filter((el) => el.children.length === 0 && fold(el.getAttribute('title') || el.textContent || '') === wanted && !el.closest(OUTSIDE));
  for (const leaf of leaves) {
    let top: HTMLElement | null = null;
    for (let node = leaf.parentElement, depth = 0; node && depth < 20; node = node.parentElement, depth++) {
      if (node === document.body || node.id === 'app' || node.querySelector(OUTSIDE)) break;
      top = node;
    }
    if (top && PROFILE_HINT.test(top.textContent || '')) return top;
  }
  return null;
}

export function textLeaves(root: HTMLElement): string[] {
  return [...root.querySelectorAll('span, div, p')]
    .filter((el) => el.children.length === 0 || [...el.children].every((c) => c.tagName === 'IMG'))
    .map((el) => clean(readText(el)))
    .filter(Boolean);
}

/** Telefone mostrado no painel do contato (o primeiro número no formato +55 …). */
export function phoneInPanel(panel: HTMLElement): string {
  for (const t of textLeaves(panel)) {
    if (/^\+\d/.test(t) && looksLikePhone(t)) return normalizePhone(t);
  }
  return '';
}

export function membersInfo(panel: HTMLElement): { count: number; heading: HTMLElement | null; viewAll: HTMLElement | null } {
  let heading: HTMLElement | null = null;
  let count = 0;
  for (const el of panel.querySelectorAll<HTMLElement>('span, div, h2, h3')) {
    const m = MEMBERS_HEADING.exec(clean(el.textContent));
    if (m && el.children.length <= 1) {
      heading = el;
      count = Number(m[1].replace(/[.,]/g, ''));
      break;
    }
  }
  const viewAll = [...panel.querySelectorAll<HTMLElement>('[role="button"], button, div[tabindex], span')]
    .find((el) => VIEW_ALL.test(clean(el.textContent))) || null;
  return { count, heading, viewAll };
}

export interface MemberRow {
  name: string;
  phone: string;
  admin: boolean;
  self: boolean;
}

/** Linhas de membro de um painel/lista (nome ou número, "Admin do grupo", "Você"). */
export function readMemberRows(root: HTMLElement, after: HTMLElement | null = null): { el: HTMLElement; member: MemberRow }[] {
  const rows = [...root.querySelectorAll<HTMLElement>('[role="listitem"], [role="row"], [data-testid*="participant" i], [role="button"]')]
    .filter((el) => !el.parentElement?.closest('[role="listitem"], [role="row"], [data-testid*="participant" i]'))
    // só o que vem depois do título "N membros" (o nome do grupo no topo do painel não é membro)
    .filter((el) => !after || Boolean(after.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING));
  const out: { el: HTMLElement; member: MemberRow }[] = [];
  for (const el of rows) {
    const leaves = textLeaves(el);
    if (!leaves.length || leaves.some((t) => VIEW_ALL.test(t) || MEMBERS_HEADING.test(t))) continue;
    const titled = el.querySelector<HTMLElement>('span[title]');
    const admin = leaves.some((t) => ADMIN.test(t));
    const self = leaves.some((t) => SELF.test(t));
    const phoneText = leaves.find((t) => looksLikePhone(t)) || '';
    // botões do painel ("Sair do grupo", "Denunciar") não têm nome com title nem número
    if (!titled && !phoneText) continue;
    const push = leaves.find((t) => t.startsWith('~')) || '';
    let name = titled ? clean(titled.getAttribute('title') || titled.textContent) : leaves[0];
    if (looksLikePhone(name)) name = push.replace(/^~\s*/, '');
    if (!name && !phoneText) continue;
    if (ADMIN.test(name) || SELF.test(name)) continue;
    out.push({ el, member: { name, phone: normalizePhone(phoneText), admin, self } });
  }
  return out;
}

export function closeButtonIn(root: HTMLElement): HTMLElement | null {
  for (const sel of SEL.closeButton) {
    const el = [...root.querySelectorAll<HTMLElement>(sel)].find((c) => !c.closest(OUTSIDE));
    if (el) return (el.closest('[role="button"], button') as HTMLElement) || el;
  }
  return null;
}

/** Linhas com hora ("14:05") mas sem data-id: as mensagens perderam a marca que a extensão usa. */
export function rowsLookLikeMessages(list: Unit[]): boolean {
  let withTime = 0;
  for (const u of list) {
    if (u.node) return false;
    const leaves = [...u.row.querySelectorAll('span, div')].filter((el) => el.children.length === 0);
    if (leaves.some((el) => TIME_ONLY.test(clean(el.textContent)))) withTime++;
  }
  return withTime >= 3;
}

export function openDialog(): HTMLElement | null {
  // offsetParent é null em elementos position:fixed (comum em janelas): usa o tamanho na tela
  const list = qa('dialog').filter((d) => d.getClientRects().length > 0);
  return list.length ? list[list.length - 1] : null;
}

export { TIME_ONLY, parseTime };
