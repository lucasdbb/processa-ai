// Painel lateral: escolhe conversas e opções, inicia a exportação e mostra o
// progresso. O trabalho em si roda no content script (leitura) e no documento
// offscreen (montagem do .zip); o estado vem de chrome.storage.session.

import { t, localizePage, uiLocale } from '../shared/i18n';
import { olderLoadsPerMinute } from '../shared/pace';
import type { ListReply, RuntimeMsg, StatusReply, TabMsg } from '../shared/protocol';
import type {
  ChatFormat, ChatProgress, ChatSummary, ContactFormat, ExportRequest, JobSnapshot, PaceName,
} from '../shared/types';

const WA_URL = 'https://web.whatsapp.com/';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

interface Prefs {
  tab: 'chats' | 'contacts';
  formats: ChatFormat[];
  cformats: ContactFormat[];
  includeMedia: boolean;
  pace: PaceName;
  period: 'all' | 'range';
}

const DEFAULT_PREFS: Prefs = { tab: 'chats', formats: ['html'], cformats: ['xlsx'], includeMedia: true, pace: 'normal', period: 'all' };

let prefs: Prefs = { ...DEFAULT_PREFS };
let tabId: number | null = null;
let chats: ChatSummary[] = [];
const selected = new Set<string>();
let job: JobSnapshot | null = null;
let listing = false;
/** De onde a lista veio: dados internos do WhatsApp Web (sem abrir as conversas) ou tela. */
let listSource: 'store' | 'dom' = 'dom';
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let lastAnnounced = '';

/**
 * Conversa que não pode ser marcada: não lida lida pela tela (abrir a marcaria como
 * lida). Pelos dados internos, a conversa não é aberta e continua não lida.
 */
const locked = (c: ChatSummary) => c.unread && c.source !== 'store';

/** Última atividade como a lista do WhatsApp mostra: hora, "Ontem", dia da semana ou data. */
function whenText(ts?: number): string {
  if (!ts) return '';
  const d = new Date(ts * 1000);
  const now = new Date();
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  const loc = uiLocale();
  if (diff <= 0) return new Intl.DateTimeFormat(loc, { hour: '2-digit', minute: '2-digit' }).format(d);
  if (diff === 1) return t('yesterday');
  if (diff < 7) return new Intl.DateTimeFormat(loc, { weekday: 'long' }).format(d);
  return new Intl.DateTimeFormat(loc, { day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const num = (n: number) => new Intl.NumberFormat(uiLocale()).format(n);

function bytesText(n: number): string {
  const units = ['B', 'KB', 'MB', 'GB'];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${new Intl.NumberFormat(uiLocale(), { maximumFractionDigits: i ? 1 : 0 }).format(v)} ${units[i]}`;
}

function announce(text: string): void {
  if (text && text !== lastAnnounced) {
    lastAnnounced = text;
    $('live').textContent = text;
  }
}

function isActiveJob(j: JobSnapshot | null): boolean {
  return Boolean(j && j.state !== 'done' && j.state !== 'failed');
}

// ─── Preferências ───

async function loadPrefs(): Promise<Prefs> {
  const data = await chrome.storage.local.get('prefs');
  return { ...DEFAULT_PREFS, ...((data.prefs as Partial<Prefs>) || {}) };
}

function savePrefs(): void {
  chrome.storage.local.set({ prefs }).catch(() => {});
}

function applyPrefs(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-format]').forEach((b) => b.setAttribute('aria-pressed', String(prefs.formats.includes(b.dataset.format as ChatFormat))));
  document.querySelectorAll<HTMLButtonElement>('[data-cformat]').forEach((b) => b.setAttribute('aria-pressed', String(prefs.cformats.includes(b.dataset.cformat as ContactFormat))));
  document.querySelectorAll<HTMLButtonElement>('[data-period]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.period === prefs.period)));
  $('dates').hidden = prefs.period !== 'range';
  document.querySelectorAll<HTMLButtonElement>('[data-media]').forEach((b) => b.setAttribute('aria-checked', String((b.dataset.media === 'with') === prefs.includeMedia)));
  $('media-hint').textContent = t(prefs.includeMedia ? 'mediaWithHint' : 'mediaWithoutHint');
  $<HTMLSelectElement>('pace').value = prefs.pace;
  $('pace-hint').textContent = t('paceHint', [olderLoadsPerMinute(prefs.pace)]);
  selectTab(prefs.tab, false);
}

// ─── Abas (padrão WAI-ARIA: setas trocam a aba) ───

function selectTab(tab: 'chats' | 'contacts', focus: boolean): void {
  prefs.tab = tab;
  const chatsTab = $('tab-chats');
  const contactsTab = $('tab-contacts');
  chatsTab.setAttribute('aria-selected', String(tab === 'chats'));
  contactsTab.setAttribute('aria-selected', String(tab === 'contacts'));
  chatsTab.tabIndex = tab === 'chats' ? 0 : -1;
  contactsTab.tabIndex = tab === 'contacts' ? 0 : -1;
  $('panel-chats').hidden = tab !== 'chats';
  $('panel-contacts').hidden = tab !== 'contacts';
  if (focus) (tab === 'chats' ? chatsTab : contactsTab).focus();
  renderSelection();
}

// ─── Estado da aba do WhatsApp ───

type StateKind = 'no-tab' | 'reload' | 'logged-out' | 'loading' | 'interface-changed' | 'busy';

function showState(kind: StateKind | null, detail = ''): void {
  const card = $('state-card');
  if (!kind) {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  const k = kind.replace(/-/g, '_'); // nomes de mensagem do chrome.i18n não aceitam hífen
  $('state-title').textContent = t(`state_${k}_title`);
  $('state-text').textContent = t(`state_${k}_text`);
  const det = $('state-detail');
  det.hidden = !detail;
  det.textContent = detail ? t('stateDetail', [detail]) : '';
  const action = $<HTMLButtonElement>('state-action');
  action.hidden = !(kind === 'no-tab' || kind === 'reload');
  action.textContent = kind === 'no-tab' ? t('openWhatsApp') : t('reloadTab');
  action.dataset.kind = kind;
  $('form-view').hidden = true;
  $('btn-refresh').hidden = kind !== 'interface-changed';
  $('state-diag').hidden = kind !== 'interface-changed';
  announce(t(`state_${k}_title`));
}

async function findWaTab(): Promise<chrome.tabs.Tab | null> {
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (active?.url?.startsWith(WA_URL)) return active;
  const here = await chrome.tabs.query({ url: `${WA_URL}*`, currentWindow: true });
  if (here.length) return here[0];
  // WhatsApp Web aberto em outra janela também serve
  const anywhere = await chrome.tabs.query({ url: `${WA_URL}*` });
  return anywhere[0] || null;
}

async function refreshTab(reloadList = false): Promise<void> {
  if (pollTimer) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
  if (job) return; // o trabalho (ou o resultado dele) ocupa o painel
  const tab = await findWaTab();
  if (!tab || tab.id == null) {
    tabId = null;
    showState('no-tab');
    return;
  }
  const changedTab = tabId !== tab.id;
  tabId = tab.id;
  const status = (await chrome.tabs.sendMessage(tabId, { type: 'cs-status' } satisfies TabMsg).catch(() => null)) as StatusReply | null;
  if (!status) {
    showState('reload');
    return;
  }
  if (status.state === 'ready') {
    showState(null);
    $('form-view').hidden = false;
    $('btn-refresh').hidden = false;
    if (!chats.length || reloadList || changedTab) await loadList();
    return;
  }
  showState(status.state as StateKind, status.missing.join(', '));
  if (status.state === 'loading' || status.state === 'logged-out' || status.state === 'busy') {
    pollTimer = setTimeout(() => refreshTab(), 2500);
  }
}

async function loadList(): Promise<void> {
  if (listing || tabId == null) return;
  listing = true;
  $('list-loading').hidden = false;
  $('chat-list').replaceChildren();
  $('list-empty').hidden = true;
  renderSelection();
  const res = (await chrome.tabs.sendMessage(tabId, { type: 'cs-list-chats' } satisfies TabMsg).catch(() => null)) as ListReply | null;
  listing = false;
  $('list-loading').hidden = true;
  if (!res) {
    showState('reload');
    return;
  }
  if (!res.ok) {
    if (res.state === 'interface-changed' || res.state === 'logged-out' || res.state === 'loading' || res.state === 'busy') {
      showState(res.state, res.missing.join(', '));
    } else {
      $('list-empty').hidden = false;
      $('list-empty').textContent = t('listError');
    }
    return;
  }
  chats = res.chats;
  listSource = res.source === 'store' ? 'store' : 'dom';
  // o diagnóstico depois de reabrir o painel (sem a lista carregada) ainda diz de onde ela veio
  chrome.storage.session.set({ lastList: listSummary() }).catch(() => {});
  const keys = new Set(chats.map((c) => c.key));
  for (const k of [...selected]) if (!keys.has(k)) selected.delete(k);
  for (const c of chats) if (locked(c)) selected.delete(c.key);
  renderList();
  announce(t('listLoaded', [chats.length]));
}

// ─── Lista ───

const GROUP_ICON = '<svg class="kind-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="9" r="3.2" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="16.5" cy="10" r="2.6" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3.5 19c.6-3 3-4.6 5.5-4.6s4.9 1.6 5.5 4.6M14.5 15.2c2.6-.4 5 .9 5.8 3.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

function visibleChats(): ChatSummary[] {
  const q = fold($<HTMLInputElement>('search').value.trim());
  return q ? chats.filter((c) => fold(c.title).includes(q)) : chats;
}

function renderList(): void {
  const list = $('chat-list');
  const items = visibleChats();
  const frag = document.createDocumentFragment();
  for (const c of items) {
    const li = document.createElement('li');
    const label = document.createElement('label');
    label.className = `chat-row${locked(c) ? ' locked' : ''}${selected.has(c.key) ? ' selected' : ''}`;
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.dataset.key = c.key;
    box.checked = selected.has(c.key);
    box.disabled = locked(c);
    const name = document.createElement('span');
    name.className = 'chat-name';
    name.textContent = c.title;
    name.title = c.title;
    const meta = document.createElement('span');
    meta.className = 'chat-meta';
    if (c.kind === 'group') {
      meta.insertAdjacentHTML('beforeend', GROUP_ICON);
      const sr = document.createElement('span');
      sr.className = 'visually-hidden';
      sr.textContent = t('kindGroup');
      meta.append(sr);
    }
    if (c.archived) {
      const badge = document.createElement('span');
      badge.className = 'badge badge-muted';
      badge.textContent = t('archivedBadge');
      meta.append(badge);
    }
    const when = c.lastActivity || whenText(c.lastTs);
    if (c.unread) {
      const badge = document.createElement('span');
      badge.className = 'badge badge-warn';
      badge.textContent = t('unreadBadge');
      meta.append(badge);
      box.setAttribute('aria-describedby', 'unread-note');
    } else if (when) {
      meta.append(document.createTextNode(when));
    }
    label.append(box, name, meta);
    li.append(label);
    frag.append(li);
  }
  list.replaceChildren(frag);
  const empty = $('list-empty');
  empty.hidden = listing || items.length > 0;
  empty.textContent = chats.length ? t('searchEmpty') : t('listEmpty');
  const unread = chats.filter((c) => c.unread).length;
  const note = $('unread-note');
  note.hidden = unread === 0;
  const store = listSource === 'store';
  note.textContent = unread === 1 ? t(store ? 'unreadStoreNoteOne' : 'unreadNoteOne') : unread ? t(store ? 'unreadStoreNote' : 'unreadNote', [num(unread)]) : '';
  const source = $('list-source');
  source.hidden = chats.length === 0;
  source.textContent = t(store ? 'sourceStore' : 'sourceDom');
  renderSelection();
}

function renderSelection(): void {
  const enabled = visibleChats().filter((c) => !locked(c));
  const chosen = enabled.filter((c) => selected.has(c.key)).length;
  const all = $<HTMLInputElement>('select-all');
  all.disabled = enabled.length === 0;
  all.checked = enabled.length > 0 && chosen === enabled.length;
  all.indeterminate = chosen > 0 && chosen < enabled.length;
  $('selected-count').textContent = t('selectedCount', [num(selected.size), num(chats.length)]);
  const n = selected.size;
  $('btn-export-label').textContent = prefs.tab === 'chats'
    ? (n === 1 ? t('exportChatsOne') : t('exportChatsMany', [num(n)]))
    : (n === 1 ? t('exportContactsOne') : t('exportContactsMany', [num(n)]));
  const formatsOk = prefs.tab === 'chats' ? prefs.formats.length > 0 : prefs.cformats.length > 0;
  $<HTMLButtonElement>('btn-export').disabled = n === 0 || !formatsOk || listing;
}

// ─── Formulário ───

function toggleFormat(list: string[], value: string): string[] {
  const next = list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
  return next.length ? next : list; // pelo menos um formato
}

function dateError(): string {
  if (prefs.period !== 'range') return '';
  const from = $<HTMLInputElement>('date-from').value;
  const to = $<HTMLInputElement>('date-to').value;
  if (!from && !to) return t('dateNeedOne');
  if (from && to && from > to) return t('dateOrder');
  return '';
}

function buildRequest(): ExportRequest {
  const list = chats.filter((c) => selected.has(c.key) && !locked(c));
  if (prefs.tab === 'contacts') {
    return { kind: 'contacts', chats: list, formats: prefs.cformats, pace: prefs.pace, locale: uiLocale() };
  }
  const range = prefs.period === 'range';
  return {
    kind: 'chats',
    chats: list,
    formats: prefs.formats,
    includeMedia: prefs.includeMedia,
    from: range ? $<HTMLInputElement>('date-from').value || null : null,
    to: range ? $<HTMLInputElement>('date-to').value || null : null,
    pace: prefs.pace,
    locale: uiLocale(),
  };
}

function showFormError(text: string): void {
  const el = $('form-error');
  el.hidden = !text;
  el.textContent = text;
}

async function startExport(): Promise<void> {
  showFormError('');
  const err = prefs.tab === 'chats' ? dateError() : '';
  $('date-error').hidden = !err;
  $('date-error').textContent = err;
  if (err) return;
  if (prefs.tab === 'contacts') {
    const { contactsNoticeAccepted } = await chrome.storage.local.get('contactsNoticeAccepted');
    if (!contactsNoticeAccepted) {
      openNotice();
      return;
    }
  }
  if (tabId == null) return;
  const btn = $<HTMLButtonElement>('btn-export');
  btn.disabled = true;
  const res = await chrome.runtime.sendMessage({ type: 'start-job', tabId, request: buildRequest() } satisfies RuntimeMsg).catch(() => null);
  if (!res || !res.ok) {
    const code = String((res && res.error) || 'unknown').replace(/-/g, '_');
    showFormError(chrome.i18n.getMessage(`startError_${code}`) || t('startError_unknown'));
    btn.disabled = false;
  }
}

function openNotice(): void {
  const dialog = $<HTMLDialogElement>('notice');
  $<HTMLInputElement>('notice-agree').checked = false;
  $<HTMLButtonElement>('notice-ok').disabled = true;
  dialog.showModal();
  $('notice-agree').focus();
}

// ─── Progresso ───

const STATUS_ICON: Record<string, string> = {
  done: '<path d="M5 12.5 10 17.5 19.5 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
  partial: '<path d="M12 4a8 8 0 1 0 0 16z" fill="currentColor"/><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2"/>',
  skipped: '<path d="M6 12h12" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
  error: '<path d="M7 7l10 10M17 7 7 17" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
  reading: '<circle cx="12" cy="12" r="4.5" fill="currentColor"/>',
  pending: '<circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/>',
};

function reasonText(reason: string): string {
  const v = chrome.i18n.getMessage(`reason_${reason.replace(/-/g, '_')}`);
  return v || t('reason_error');
}

function chatDetail(c: ChatProgress, kind: JobSnapshot['kind']): string {
  switch (c.status) {
    case 'done': {
      if (kind === 'contacts') return c.contacts === 1 ? t('detailContactsOne') : t('detailContactsMany', [num(c.contacts)]);
      const plural = (n: number, one: string, many: string) => (n === 1 ? t(one) : t(many, [num(n)]));
      const parts = [plural(c.messages, 'detailMessagesOne', 'detailMessagesMany')];
      if (c.mediaSaved) parts.push(plural(c.mediaSaved, 'detailMediaOne', 'detailMediaMany'));
      if (c.mediaMissing) parts.push(plural(c.mediaMissing, 'detailMissingOne', 'detailMissingMany'));
      return parts.join(' · ');
    }
    case 'partial':
      if (c.reason === 'stuck' || c.reason === 'limit' || c.reason === 'unconfirmed' || c.reason === 'read-failed') {
        // o motivo já diz "incompleta"; depois, quanto foi salvo
        const saved = kind === 'contacts'
          ? (c.contacts === 1 ? t('detailContactsOne') : t('detailContactsMany', [num(c.contacts)]))
          : (c.messages === 1 ? t('detailMessagesOne') : t('detailMessagesMany', [num(c.messages)]));
        return `${reasonText(c.reason)} · ${saved}`;
      }
      return kind === 'contacts' ? t('detailPartialContacts', [num(c.contacts)]) : t('detailPartial', [num(c.messages)]);
    case 'skipped':
    case 'error':
      return reasonText(c.reason);
    case 'reading':
      return t('detailReading');
    default:
      return t('detailPending');
  }
}

function phaseText(j: JobSnapshot): string {
  const cur = j.current;
  if (!cur) return j.state === 'finishing' ? t('phaseFinishing') : t('phaseStarting');
  const name = cur.title;
  switch (cur.phase) {
    case 'open': return t('phaseOpen', [name]);
    case 'older': return t('phaseOlder', [name, num(cur.read)]);
    case 'info': return t('phaseInfo', [name]);
    case 'members': return t('phaseMembers', [name, num(cur.read)]);
    case 'paused': return t('phasePausedShort', [name]);
    case 'media': return cur.total ? t('phaseMediaOf', [name, num(cur.read), num(cur.total)]) : t('phaseMedia', [name, num(cur.read)]);
    case 'history': return t('phaseHistory', [name, num(cur.read)]);
    default: return t('phaseReading', [name, num(cur.read)]);
  }
}

function renderJob(): void {
  if (!job) {
    $('job-view').hidden = true;
    refreshTab();
    return;
  }
  showState(null);
  $('form-view').hidden = true;
  $('btn-refresh').hidden = true;
  $('job-view').hidden = false;
  const j = job;
  const active = isActiveJob(j);
  const finished = j.chats.filter((c) => c.status !== 'pending' && c.status !== 'reading').length;
  const dot = $('job-dot');
  dot.classList.toggle('paused', j.state === 'paused');
  dot.classList.toggle('done', !active);

  if (active) {
    $('job-overline').textContent = j.kind === 'chats' ? t('jobOverlineChats') : t('jobOverlineContacts');
    $('job-title').textContent = j.current ? t('jobTitleProgress', [num(j.current.index + 1), num(j.total)]) : t('jobTitleStarting');
    $('job-current').textContent = phaseText(j);
    const left = j.total - finished;
    $('job-remaining').textContent = left === 1 ? t('remainingOne') : t('remainingMany', [num(left)]);
  } else if (j.empty && j.state !== 'failed') {
    // nada exportado: sem .zip; a lista abaixo diz o motivo de cada conversa
    $('job-overline').textContent = t('jobEnd_empty_overline');
    $('job-title').textContent = t(j.kind === 'contacts' ? 'jobEnd_empty_contacts_title' : 'jobEnd_empty_title');
    $('job-current').textContent = t('jobEmptyText');
    $('job-remaining').textContent = '';
    announce($('job-title').textContent || '');
  } else {
    const reason = j.state === 'failed' ? 'failed' : j.endReason || 'done';
    $('job-overline').textContent = t(`jobEnd_${reason.replace(/-/g, '_')}_overline`);
    $('job-title').textContent = t(`jobEnd_${reason.replace(/-/g, '_')}_title`);
    const out = j.output;
    let line = '';
    if (out) {
      const state = out.state === 'saved' ? t('outputSaved') : out.state === 'failed' ? t('outputFailed', [out.error]) : t('outputSaving');
      line = `${out.filename} · ${bytesText(out.bytes)} · ${state}`;
    } else if (j.error) {
      line = t('jobFailedText', [j.error]);
    }
    $('job-current').textContent = line;
    $('job-remaining').textContent = t('jobSummary', [num(j.chats.filter((c) => c.status === 'done').length), num(j.total)]);
    announce($('job-title').textContent || '');
  }
  const bar = $('job-bar');
  const pct = j.total ? Math.round(((active ? finished : j.total) / j.total) * 100) : 0;
  bar.setAttribute('aria-valuemax', String(j.total));
  bar.setAttribute('aria-valuenow', String(active ? finished : j.total));
  $('job-bar-fill').style.width = `${pct}%`;

  const paused = $('job-paused');
  paused.hidden = j.state !== 'paused';
  paused.textContent = t('jobPaused');

  const warn = $('job-warning');
  const warnText = !active && j.endReason === 'interface-changed'
    ? t(j.empty ? 'interfaceChangedEmptyText' : 'interfaceChangedText', [j.interfaceChanged || '?'])
    : '';
  warn.hidden = !warnText;
  warn.textContent = warnText;

  $('job-keep').hidden = !active;
  $('btn-cancel').hidden = !active;
  $<HTMLButtonElement>('btn-cancel').disabled = j.state === 'finishing';
  $('btn-show').hidden = active || !j.output || j.output.downloadId == null;
  $('btn-new').hidden = active;
  $('btn-diag').hidden = active;

  const ol = $('job-chats');
  const frag = document.createDocumentFragment();
  for (const c of j.chats) {
    const li = document.createElement('li');
    if (j.current && j.current.index === c.index && active) li.className = 'current';
    const status = active && j.current && j.current.index === c.index ? 'reading' : c.status;
    li.innerHTML = `<svg class="st ${status}" viewBox="0 0 24 24" aria-hidden="true">${STATUS_ICON[status] || STATUS_ICON.pending}</svg>`;
    const box = document.createElement('div');
    const name = document.createElement('p');
    name.className = 'name';
    name.textContent = c.title;
    const detail = document.createElement('p');
    detail.className = 'detail';
    detail.textContent = chatDetail({ ...c, status }, j.kind);
    box.append(name, detail);
    li.append(box);
    frag.append(li);
  }
  ol.replaceChildren(frag);
}

// ─── Diagnóstico (só estrutura e contagens; nenhum nome, número ou texto) ───

function jobSummary(j: JobSnapshot): Record<string, unknown> {
  return {
    kind: j.kind,
    state: j.state,
    endReason: j.endReason,
    interfaceChanged: j.interfaceChanged || null,
    empty: Boolean(j.empty),
    error: j.error || null,
    output: j.output ? { state: j.output.state, bytes: j.output.bytes, error: j.output.error || null } : null,
    chats: j.chats.map((c) => ({
      status: c.status, reason: c.reason || null, detail: c.detail || null, source: c.source || null,
      messages: c.messages, mediaSaved: c.mediaSaved, mediaMissing: c.mediaMissing, contacts: c.contacts,
    })),
  };
}

/** Resumo da lista (só contagens). */
function listSummary(): Record<string, unknown> {
  return {
    source: listSource,
    chats: chats.length,
    unread: chats.filter((c) => c.unread).length,
    archived: chats.filter((c) => c.archived).length,
    groups: chats.filter((c) => c.kind === 'group').length,
  };
}

async function openDiagnostic(): Promise<void> {
  const dialog = $<HTMLDialogElement>('diag');
  const out = $<HTMLTextAreaElement>('diag-output');
  out.value = t('diagLoading');
  $('diag-status').textContent = '';
  dialog.showModal();
  // painel reaberto depois da exportação: a aba é a do trabalho, e a lista, a última lida
  const target = tabId ?? (job ? job.tabId : null);
  const page = target != null
    ? await chrome.tabs.sendMessage(target, { type: 'cs-diag' } satisfies TabMsg).catch((err) => ({ error: String((err as Error)?.message || err) }))
    : { error: 'sem-aba' };
  const saved = chats.length ? null : await chrome.storage.session.get('lastList').then((d) => (d.lastList as Record<string, unknown>) || null).catch(() => null);
  const report = {
    extension: chrome.runtime.getManifest().version,
    chrome: (/Chrome\/([\d.]+)/.exec(navigator.userAgent) || [])[1] || null,
    locale: uiLocale(),
    at: new Date().toISOString(),
    list: saved ? { ...saved, saved: true } : listSummary(),
    job: job ? jobSummary(job) : null,
    page,
  };
  out.value = JSON.stringify(report, null, 2);
  out.focus();
  out.select();
}

async function copyDiagnostic(): Promise<void> {
  const out = $<HTMLTextAreaElement>('diag-output');
  try {
    await navigator.clipboard.writeText(out.value);
    $('diag-status').textContent = t('diagCopied');
  } catch {
    out.focus();
    out.select();
    $('diag-status').textContent = t('diagCopyFailed');
  }
}

// ─── Atalho ───

async function renderShortcut(): Promise<void> {
  const commands = await chrome.commands.getAll().catch(() => []);
  const cmd = commands.find((c) => c.name === '_execute_action');
  const el = $('shortcut');
  if (!cmd || !cmd.shortcut) {
    el.hidden = true;
    return;
  }
  const [before, after] = t('footerShortcut', ['{{K}}']).split('{{K}}');
  el.replaceChildren(document.createTextNode(before || ''));
  cmd.shortcut.split('+').forEach((key, i) => {
    if (i) el.append(document.createTextNode('+'));
    const kbd = document.createElement('kbd');
    kbd.textContent = key;
    el.append(kbd);
  });
  el.append(document.createTextNode(after || ''));
  el.hidden = false;
}

// ─── Eventos ───

function bind(): void {
  $('tab-chats').addEventListener('click', () => {
    selectTab('chats', false);
    savePrefs();
  });
  $('tab-contacts').addEventListener('click', () => {
    selectTab('contacts', false);
    savePrefs();
  });
  for (const id of ['tab-chats', 'tab-contacts']) {
    $(id).addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        const next = e.key === 'Home' ? 'chats' : e.key === 'End' ? 'contacts' : prefs.tab === 'chats' ? 'contacts' : 'chats';
        selectTab(next, true);
        savePrefs();
      }
    });
  }
  $('search').addEventListener('input', renderList);
  $('chat-list').addEventListener('change', (e) => {
    const box = e.target as HTMLInputElement;
    const key = box.dataset.key;
    if (!key) return;
    if (box.checked) selected.add(key);
    else selected.delete(key);
    box.closest('.chat-row')?.classList.toggle('selected', box.checked);
    renderSelection();
  });
  $('select-all').addEventListener('change', (e) => {
    const on = (e.target as HTMLInputElement).checked;
    for (const c of visibleChats()) {
      if (locked(c)) continue;
      if (on) selected.add(c.key);
      else selected.delete(c.key);
    }
    renderList();
  });
  document.querySelectorAll<HTMLButtonElement>('[data-format]').forEach((b) => b.addEventListener('click', () => {
    prefs.formats = toggleFormat(prefs.formats, b.dataset.format!) as ChatFormat[];
    applyPrefs();
    savePrefs();
  }));
  document.querySelectorAll<HTMLButtonElement>('[data-cformat]').forEach((b) => b.addEventListener('click', () => {
    prefs.cformats = toggleFormat(prefs.cformats, b.dataset.cformat!) as ContactFormat[];
    applyPrefs();
    savePrefs();
  }));
  document.querySelectorAll<HTMLButtonElement>('[data-period]').forEach((b) => b.addEventListener('click', () => {
    prefs.period = b.dataset.period as Prefs['period'];
    applyPrefs();
    savePrefs();
    if (prefs.period === 'range') $('date-from').focus();
  }));
  document.querySelectorAll<HTMLButtonElement>('[data-media]').forEach((b) => b.addEventListener('click', () => {
    prefs.includeMedia = b.dataset.media === 'with';
    applyPrefs();
    savePrefs();
  }));
  $('pace').addEventListener('change', (e) => {
    prefs.pace = (e.target as HTMLSelectElement).value as PaceName;
    applyPrefs();
    savePrefs();
  });
  for (const id of ['date-from', 'date-to']) {
    $(id).addEventListener('change', () => {
      const err = dateError();
      $('date-error').hidden = !err;
      $('date-error').textContent = err;
    });
  }
  $('btn-export').addEventListener('click', startExport);
  $('btn-refresh').addEventListener('click', () => refreshTab(true));
  $('state-action').addEventListener('click', async () => {
    const kind = $('state-action').dataset.kind;
    if (kind === 'no-tab') await chrome.tabs.create({ url: WA_URL });
    else if (kind === 'reload' && tabId != null) await chrome.tabs.reload(tabId);
    setTimeout(() => refreshTab(true), 1500);
  });

  // aviso de uso responsável (uma vez, antes da primeira exportação de contatos)
  $('notice-agree').addEventListener('change', (e) => {
    $<HTMLButtonElement>('notice-ok').disabled = !(e.target as HTMLInputElement).checked;
  });
  $('notice-back').addEventListener('click', () => $<HTMLDialogElement>('notice').close());
  $('notice-ok').addEventListener('click', async () => {
    await chrome.storage.local.set({ contactsNoticeAccepted: Date.now() });
    $<HTMLDialogElement>('notice').close();
    startExport();
  });

  $('btn-cancel').addEventListener('click', () => $<HTMLDialogElement>('confirm-cancel').showModal());
  $('cancel-back').addEventListener('click', () => $<HTMLDialogElement>('confirm-cancel').close());
  $('cancel-ok').addEventListener('click', async () => {
    $<HTMLDialogElement>('confirm-cancel').close();
    $<HTMLButtonElement>('btn-cancel').disabled = true;
    await chrome.runtime.sendMessage({ type: 'cancel-job' } satisfies RuntimeMsg).catch(() => {});
  });
  $('btn-show').addEventListener('click', () => chrome.runtime.sendMessage({ type: 'show-download' } satisfies RuntimeMsg).catch(() => {}));
  $('btn-diag').addEventListener('click', openDiagnostic);
  $('state-diag').addEventListener('click', openDiagnostic);
  $('diag-close').addEventListener('click', () => $<HTMLDialogElement>('diag').close());
  $('diag-copy').addEventListener('click', copyDiagnostic);
  $('btn-new').addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'clear-job' } satisfies RuntimeMsg).catch(() => {});
    job = null;
    $('job-view').hidden = true;
    await refreshTab(true);
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'session' || !changes.job) return;
    const before = job;
    job = (changes.job.newValue as JobSnapshot) || null;
    if (before && !job) {
      $('job-view').hidden = true;
      refreshTab(true);
      return;
    }
    renderJob();
  });
  let refreshTimer: ReturnType<typeof setTimeout> | null = null;
  const softRefresh = () => {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => refreshTab(), 400);
  };
  chrome.tabs.onActivated.addListener(softRefresh);
  chrome.tabs.onUpdated.addListener((_id, info) => {
    if (info.status === 'complete' || info.url) softRefresh();
  });
}

async function init(): Promise<void> {
  localizePage();
  prefs = await loadPrefs();
  bind();
  applyPrefs();
  renderShortcut();
  const data = await chrome.storage.session.get('job');
  job = (data.job as JobSnapshot) || null;
  if (job) renderJob();
  else await refreshTab(true);
}

init();
