// Relatório da exportação (relatorio.txt e relatorio.json): o que foi exportado,
// o que ficou de fora e por quê.

import type { ChatNotes } from '../shared/protocol';
import { localIso } from '../shared/parse';
import type { ChatKind, ChatStatus, EndReason, ExportRequest, Locale, MediaStatus, MessageType } from '../shared/types';
import { formatDateTime, labelsFor, mediaStatusText } from './labels';

export interface MissingMedia {
  when: Date | null;
  timeText: string;
  type: MessageType;
  status: MediaStatus;
  name: string;
  reason?: string;
}

export interface ChatSummaryReport {
  index: number;
  title: string;
  folder: string;
  kind: ChatKind;
  status: ChatStatus;
  reason: string;
  messages: number;
  first: Date | null;
  last: Date | null;
  undated: number;
  outOfRange: number;
  mediaSaved: number;
  missing: MissingMedia[];
  contacts: number;
  notes: ChatNotes | null;
  /** Como foi lida: dados internos do WhatsApp Web (sem abrir) ou tela. */
  source?: 'store' | 'dom';
  /** Detalhe técnico de um erro (sem conteúdo das conversas). */
  detail?: string;
}

export interface ReportData {
  request: ExportRequest;
  exportedAt: Date;
  finishedAt: Date;
  endReason: EndReason;
  detail: string;
  chats: ChatSummaryReport[];
  contactsTotal?: number;
  contactsWithoutPhone?: number;
  vcfSkipped?: number;
  /** O .zip chegou perto do limite (4 GiB ou 65 mil arquivos): mídias seguintes ficaram de fora. */
  zipLimit?: boolean;
}

const T = {
  'pt-BR': {
    title: 'relatório da exportação',
    exportedAt: 'Exportado em',
    finishedAt: 'Terminado em',
    state: 'Situação',
    end: {
      done: 'concluída',
      cancelled: 'cancelada pelo usuário; o que já tinha sido lido foi salvo',
      'tab-closed': 'interrompida: a aba do WhatsApp Web foi fechada; o que já tinha sido lido foi salvo',
      'interface-changed': 'interrompida: a interface do WhatsApp Web mudou e esta versão da extensão não a reconhece',
      error: 'interrompida por um erro',
    } as Record<EndReason, string>,
    formats: 'Formatos',
    media: 'Mídias',
    mediaOn: 'incluídas',
    mediaOff: 'não incluídas',
    period: 'Período',
    all: 'todo o histórico que o WhatsApp Web carregou',
    pace: 'Ritmo de leitura',
    chats: 'Conversas',
    selected: 'selecionadas',
    statusText: {
      pending: 'não lida (a exportação parou antes)', reading: 'em leitura', done: 'exportada',
      partial: 'exportada pela metade', skipped: 'pulada', error: 'com erro',
    } as Record<ChatStatus, string>,
    reasons: {
      unread: 'tem mensagens não lidas; abrir a conversa marcaria as mensagens como lidas no seu WhatsApp',
      'not-found': 'não foi encontrada na lista de conversas',
      'not-opened': 'a conversa não abriu a tempo',
      'interface-changed': 'a interface do WhatsApp Web mudou',
      cancelled: 'leitura cancelada no meio',
      'tab-closed': 'a aba foi fechada no meio da leitura',
      hidden: 'a aba ficou escondida por tempo demais',
      stuck: 'o WhatsApp Web não terminou de carregar mensagens antigas; a parte lida foi salva',
      limit: 'a leitura parou no limite de segurança; a parte lida foi salva',
      error: 'erro inesperado',
      'became-unread': 'recebeu mensagem nova durante a exportação; abri-la agora a marcaria como lida',
      'store-failed': 'os dados do WhatsApp Web não puderam ser lidos, e a leitura pela tela não serve para esta conversa (arquivada ou com nome repetido)',
      unconfirmed: 'o WhatsApp Web parou de trazer mensagens antigas sem confirmar que chegou ao início da conversa; a parte lida foi salva',
      'read-failed': 'parte das mensagens não pôde ser lida dos dados do WhatsApp Web; a parte lida foi salva',
    } as Record<string, string>,
    source: 'Leitura',
    sources: {
      store: 'pelos dados do WhatsApp Web, sem abrir as conversas',
      dom: 'pela tela do WhatsApp Web (modo de reserva: abre cada conversa)',
      mixed: 'pelos dados do WhatsApp Web e, nas conversas indicadas, pela tela',
    } as Record<string, string>,
    byScreen: 'lida pela tela',
    messages: 'mensagens',
    from: 'de',
    to: 'a',
    mediaSaved: 'mídias salvas',
    mediaMissing: 'mídias não salvas',
    missingList: 'Mídias não salvas',
    undated: 'mensagens sem data (a tela não mostrou o dia)',
    outOfRange: 'mensagens fora do período (não exportadas)',
    unrendered: 'mensagens que a tela nunca desenhou (não exportadas)',
    stop: { top: 'a leitura chegou ao início da conversa neste computador', period: 'a leitura chegou ao início do período', limit: 'a leitura parou no limite de segurança', stuck: 'o carregamento de mensagens antigas não terminou', unconfirmed: 'o WhatsApp Web não confirmou que não há mensagens mais antigas (podem estar só no celular: abra a conversa no WhatsApp Web, role até o início e exporte de novo)', cancelled: 'a leitura foi interrompida', '': '' } as Record<string, string>,
    unreadable: 'mensagens que os dados do WhatsApp Web não deixaram ler (não exportadas)',
    mediaKept: 'mídias salvas antes da interrupção, sem a conversa, em',
    zipLimit: 'O .zip chegou perto do limite do formato (4 GB ou 65 mil arquivos): as mídias seguintes ficaram de fora. Exporte menos conversas por vez.',
    olderLoads: 'carregamentos de mensagens antigas',
    contacts: 'contatos lidos',
    contactsTotal: 'Contatos exportados (repetidos juntados)',
    withoutPhone: 'sem número visível (o WhatsApp Web não mostra o número de contatos salvos na lista de membros)',
    vcfSkipped: 'ficaram fora do VCF por não terem número',
    detail: 'Detalhe técnico',
    note: 'Extensão independente, sem vínculo com o WhatsApp ou com a Meta. Tudo foi feito no seu computador; nada foi enviado.',
  },
  en: {
    title: 'export report',
    exportedAt: 'Exported on',
    finishedAt: 'Finished on',
    state: 'Status',
    end: {
      done: 'completed',
      cancelled: 'cancelled by the user; what had been read was saved',
      'tab-closed': 'interrupted: the WhatsApp Web tab was closed; what had been read was saved',
      'interface-changed': 'interrupted: the WhatsApp Web interface changed and this version of the extension does not recognize it',
      error: 'interrupted by an error',
    } as Record<EndReason, string>,
    formats: 'Formats',
    media: 'Media',
    mediaOn: 'included',
    mediaOff: 'not included',
    period: 'Period',
    all: 'all history WhatsApp Web loaded',
    pace: 'Reading pace',
    chats: 'Chats',
    selected: 'selected',
    statusText: {
      pending: 'not read (the export stopped before)', reading: 'reading', done: 'exported',
      partial: 'partly exported', skipped: 'skipped', error: 'failed',
    } as Record<ChatStatus, string>,
    reasons: {
      unread: 'has unread messages; opening the chat would mark them as read on your WhatsApp',
      'not-found': 'was not found in the chat list',
      'not-opened': 'the chat did not open in time',
      'interface-changed': 'the WhatsApp Web interface changed',
      cancelled: 'reading cancelled midway',
      'tab-closed': 'the tab was closed midway',
      hidden: 'the tab stayed hidden for too long',
      stuck: 'WhatsApp Web did not finish loading older messages; the part read was saved',
      limit: 'reading stopped at the safety limit; the part read was saved',
      error: 'unexpected error',
      'became-unread': 'got a new message during the export; opening it now would mark it as read',
      'store-failed': 'WhatsApp Web data could not be read, and reading from the screen does not work for this chat (archived or with a repeated name)',
      unconfirmed: 'WhatsApp Web stopped returning older messages without confirming it reached the start of the chat; the part read was saved',
      'read-failed': 'some messages could not be read from WhatsApp Web data; the part read was saved',
    } as Record<string, string>,
    source: 'Reading',
    sources: {
      store: 'from WhatsApp Web data, without opening the chats',
      dom: 'from the WhatsApp Web screen (fallback mode: opens each chat)',
      mixed: 'from WhatsApp Web data and, for the marked chats, from the screen',
    } as Record<string, string>,
    byScreen: 'read from the screen',
    messages: 'messages',
    from: 'from',
    to: 'to',
    mediaSaved: 'media saved',
    mediaMissing: 'media not saved',
    missingList: 'Media not saved',
    undated: 'messages without a date (the screen did not show the day)',
    outOfRange: 'messages outside the period (not exported)',
    unrendered: 'messages the screen never drew (not exported)',
    stop: { top: 'reading reached the start of the chat on this computer', period: 'reading reached the start of the period', limit: 'reading stopped at the safety limit', stuck: 'loading older messages did not finish', unconfirmed: 'WhatsApp Web did not confirm there are no older messages (they may be only on the phone: open the chat in WhatsApp Web, scroll to the start and export again)', cancelled: 'reading was interrupted', '': '' } as Record<string, string>,
    unreadable: 'messages WhatsApp Web data did not allow reading (not exported)',
    mediaKept: 'media saved before the interruption, without the chat, in',
    zipLimit: 'The .zip got close to the format limit (4 GB or 65 thousand files): later media were left out. Export fewer chats at a time.',
    olderLoads: 'loads of older messages',
    contacts: 'contacts read',
    contactsTotal: 'Contacts exported (duplicates merged)',
    withoutPhone: 'without a visible number (WhatsApp Web does not show the number of saved contacts in the member list)',
    vcfSkipped: 'left out of the VCF for having no number',
    detail: 'Technical detail',
    note: 'Independent extension, not affiliated with WhatsApp or Meta. Everything was done on your computer; nothing was sent.',
  },
};

export function reasonText(reason: string, locale: Locale): string {
  return T[locale].reasons[reason] || reason;
}

export function renderReportText(r: ReportData): string {
  const locale = r.request.locale;
  const t = T[locale];
  const L = labelsFor(locale);
  const when = (d: Date | null) => (d ? formatDateTime(d, locale) : '?');
  const lines: string[] = [];
  lines.push(`${L.appName}: ${t.title}`, '');
  lines.push(`${t.exportedAt}: ${formatDateTime(r.exportedAt, locale)}`);
  lines.push(`${t.finishedAt}: ${formatDateTime(r.finishedAt, locale)}`);
  lines.push(`${t.state}: ${t.end[r.endReason]}`);
  if (r.detail) lines.push(`${t.detail}: ${r.detail}`);
  if (r.request.kind === 'chats') {
    const req = r.request;
    lines.push(`${t.formats}: ${req.formats.map((f) => f.toUpperCase()).join(', ')}`);
    lines.push(`${t.media}: ${req.includeMedia ? t.mediaOn : t.mediaOff}`);
    lines.push(`${t.period}: ${req.from || req.to ? `${req.from ? `${t.from} ${req.from}` : ''} ${req.to ? `${t.to} ${req.to}` : ''}`.trim() : t.all}`);
  } else {
    lines.push(`${t.formats}: ${r.request.formats.map((f) => f.toUpperCase()).join(', ')}`);
  }
  lines.push(`${t.pace}: ${r.request.pace}`);
  const begun = r.chats.filter((c) => c.status !== 'pending' && c.source);
  const store = begun.filter((c) => c.source === 'store').length;
  if (begun.length) lines.push(`${t.source}: ${t.sources[store === begun.length ? 'store' : store === 0 ? 'dom' : 'mixed']}`);
  lines.push('');

  const count = (s: ChatStatus) => r.chats.filter((c) => c.status === s).length;
  lines.push(`${t.chats}: ${r.chats.length} ${t.selected} · ${count('done')} ${t.statusText.done} · ${count('partial')} ${t.statusText.partial} · ${count('skipped')} ${t.statusText.skipped} · ${count('error')} ${t.statusText.error} · ${count('pending')} ${t.statusText.pending}`);
  if (r.zipLimit) lines.push(t.zipLimit);
  if (r.request.kind === 'contacts' && r.contactsTotal !== undefined) {
    lines.push(`${t.contactsTotal}: ${r.contactsTotal}`);
    if (r.contactsWithoutPhone) lines.push(`  ${r.contactsWithoutPhone} ${t.withoutPhone}`);
    if (r.vcfSkipped) lines.push(`  ${r.vcfSkipped} ${t.vcfSkipped}`);
  }
  lines.push('');

  for (const c of r.chats) {
    const reason = c.reason ? `: ${reasonText(c.reason, locale)}` : '';
    const mixed = begun.length > store && store > 0 && c.source === 'dom' && c.status !== 'pending' ? ` · ${t.byScreen}` : '';
    lines.push(`${c.index + 1}. ${c.title} (${t.statusText[c.status]}${reason}${mixed})`);
    if (c.detail) lines.push(`   ${t.detail}: ${c.detail}`);
    if ((c.status === 'error' || c.status === 'skipped') && c.mediaSaved && c.folder) {
      lines.push(`   ${c.mediaSaved} ${t.mediaKept} ${L.folderChats}/${c.folder}/`);
    }
    if (c.status === 'done' || c.status === 'partial') {
      if (r.request.kind === 'chats') {
        const range = c.first && c.last ? ` (${t.from} ${when(c.first)} ${t.to} ${when(c.last)})` : '';
        lines.push(`   ${c.messages} ${t.messages}${range} · ${c.mediaSaved} ${t.mediaSaved} · ${c.missing.length} ${t.mediaMissing}`);
        if (c.folder) lines.push(`   ${L.folderChats}/${c.folder}/`);
        if (c.undated) lines.push(`   ${c.undated} ${t.undated}`);
        if (c.outOfRange) lines.push(`   ${c.outOfRange} ${t.outOfRange}`);
      } else {
        lines.push(`   ${c.contacts} ${t.contacts}`);
      }
      if (c.notes) {
        if (c.notes.unrendered) lines.push(`   ${c.notes.unrendered} ${t.unrendered}`);
        if (c.notes.unreadable) lines.push(`   ${c.notes.unreadable} ${t.unreadable}`);
        const stop = t.stop[c.notes.stop];
        if (stop) lines.push(`   ${stop} · ${c.notes.olderLoads} ${t.olderLoads}`);
      }
      if (c.missing.length) {
        lines.push(`   ${t.missingList}:`);
        for (const m of c.missing.slice(0, 500)) {
          const at = m.when ? when(m.when) : m.timeText || '?';
          lines.push(`   - ${at} · ${L.types[m.type] || m.type}${m.name ? ` "${m.name}"` : ''}: ${mediaStatusText(L, m)}`);
        }
        if (c.missing.length > 500) lines.push(`   … +${c.missing.length - 500}`);
      }
    }
  }
  lines.push('', t.note, '');
  return lines.join('\r\n');
}

export function renderReportJson(r: ReportData): string {
  return JSON.stringify({
    format: 'chat-backup-report/1',
    exported_at: localIso(r.exportedAt),
    finished_at: localIso(r.finishedAt),
    end_reason: r.endReason,
    detail: r.detail || null,
    request: { ...r.request, chats: r.request.chats.map((c) => c.title) },
    contacts_total: r.contactsTotal ?? null,
    chats: r.chats.map((c) => ({
      index: c.index,
      title: c.title,
      folder: c.folder || null,
      kind: c.kind,
      status: c.status,
      reason: c.reason || null,
      messages: c.messages,
      first: c.first ? localIso(c.first) : null,
      last: c.last ? localIso(c.last) : null,
      undated: c.undated,
      out_of_range: c.outOfRange,
      media_saved: c.mediaSaved,
      media_missing: c.missing.map((m) => ({ when: m.when ? localIso(m.when) : null, time_text: m.timeText || null, type: m.type, status: m.status, reason: m.reason || null, name: m.name || null })),
      contacts: c.contacts,
      notes: c.notes,
      source: c.source || null,
      detail: c.detail || null,
    })),
  }, null, 2) + '\n';
}
