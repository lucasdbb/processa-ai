// O trabalho de exportação: recebe o que o content script leu da tela e monta o .zip.
// Não usa nenhuma API do Chrome (roda no documento offscreen e nos testes em Node).
//
// Regras:
// - uma pasta por conversa, com conversa.html/.xlsx/.json e a pasta de mídias;
// - mídia só entra no .zip inteira (cada arquivo é juntado antes de ser gravado);
// - ao cancelar ou se a aba fechar, finalize() entrega o que já foi lido, com a
//   conversa do meio marcada como incompleta, e o relatório explica.

import type { ChatNotes, CsToOff, OffToCs } from '../shared/protocol';
import type {
  ChatKind, ChatProgress, ChatStatus, EndReason, ExportRequest, JobSnapshot, RawContact, RawItem,
} from '../shared/types';
import { mergeContacts } from './contacts';
import { renderChatHtml, type ChatHeader } from './html';
import { renderChatJson } from './json';
import { renderChatMd } from './markdown';
import { labelsFor, type Labels } from './labels';
import { safeName, UniqueNames, zipName } from './names';
import { renderReportJson, renderReportText, type ChatSummaryReport, type MissingMedia } from './report';
import { chatXlsx, contactsCsv, contactsJson, contactsVcf, contactsXlsx } from './tables';
import { buildTimeline, fillAuthors } from './timeline';
import { ZipWriter } from './zip';
import { BlobSink } from '../output/sink';

/** Limites do .zip sem ZIP64, com folga para os arquivos de texto e o diretório final. */
export const ZIP_MAX_BYTES = 3.8 * 1024 * 1024 * 1024;
export const ZIP_MAX_ENTRIES = 65000;

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

interface ChatState {
  index: number;
  title: string;
  folder: string;
  kind: ChatKind;
  phone: string;
  status: ChatStatus;
  reason: string;
  items: Map<string, RawItem>;
  contacts: RawContact[];
  mediaSaved: number;
  mediaBytes: number;
  notes: ChatNotes | null;
  report: ChatSummaryReport | null;
  begun: boolean;
  /** Como foi lida: dados internos (sem abrir) ou tela. */
  source: 'store' | 'dom';
  /** Detalhe técnico de um erro (sem conteúdo das conversas). */
  detail: string;
}

export interface JobOptions {
  id: string;
  tabId: number;
  now?: () => Date;
  onChange?: () => void;
}

export interface JobResult {
  blob: Blob;
  filename: string;
  snapshot: JobSnapshot;
  /** Nenhuma conversa (ou nenhum contato) foi exportada: não vale salvar o .zip. */
  empty: boolean;
}

export class ExportJob {
  readonly id: string;
  readonly request: ExportRequest;
  private L: Labels;
  private sink = new BlobSink();
  private zip = new ZipWriter(this.sink);
  private names = new UniqueNames();
  private chats: ChatState[];
  private media: { index: number; file: string; mime: string; chunks: Uint8Array[]; bytes: number; nextSeq: number; broken: boolean } | null = null;
  /** O .zip chegou perto do limite sem ZIP64: mídias novas ficam de fora. */
  zipLimit = false;
  private now: () => Date;
  private startedAt: Date;
  private langHint = '';
  private current: JobSnapshot['current'] = null;
  private state: JobSnapshot['state'] = 'starting';
  private endReason: EndReason | null = null;
  private detail = '';
  private interfaceChanged = '';
  private finished = false;
  private root: string;
  private onChange: () => void;
  private tabId: number;

  constructor(request: ExportRequest, opts: JobOptions) {
    this.id = opts.id;
    this.tabId = opts.tabId;
    this.request = request;
    this.L = labelsFor(request.locale);
    this.now = opts.now || (() => new Date());
    this.startedAt = this.now();
    this.onChange = opts.onChange || (() => {});
    this.root = request.kind === 'chats' ? this.L.folderChats : '';
    this.chats = request.chats.map((c, index) => ({
      index,
      title: c.title,
      folder: '',
      kind: c.kind,
      phone: '',
      status: 'pending',
      reason: '',
      items: new Map(),
      contacts: [],
      mediaSaved: 0,
      mediaBytes: 0,
      notes: null,
      report: null,
      begun: false,
      source: c.source === 'store' ? 'store' : 'dom',
      detail: '',
    }));
  }

  get isFinished(): boolean {
    return this.finished;
  }

  private chat(index: number): ChatState {
    const c = this.chats[index];
    if (!c) throw new Error(`conversa ${index} não existe neste trabalho`);
    return c;
  }

  private folderOf(c: ChatState): string {
    if (!c.folder) c.folder = this.names.take(safeName(c.title, this.request.locale === 'en' ? 'chat' : 'conversa'));
    return c.folder;
  }

  /** Processa uma mensagem do content script; devolve a resposta, se houver. */
  handle(msg: CsToOff): OffToCs | null {
    if (this.finished) return msg.t === 'media' && msg.last ? { t: 'media-ok', file: msg.file, ok: false, reason: 'finished' } : null;
    switch (msg.t) {
      case 'hello':
        this.langHint = msg.langHint || '';
        this.state = 'running';
        break;
      case 'chat-begin': {
        const c = this.chat(msg.index);
        c.begun = true;
        c.status = 'reading';
        this.current = { index: msg.index, title: c.title, phase: 'open', read: 0 };
        break;
      }
      case 'chat-meta': {
        const c = this.chat(msg.index);
        c.kind = msg.kind;
        c.phone = msg.phone;
        if (msg.source) c.source = msg.source;
        break;
      }
      case 'items': {
        const c = this.chat(msg.index);
        for (const item of msg.items) c.items.set(item.key, item);
        if (this.current && this.current.index === msg.index) this.current.read = c.items.size;
        break;
      }
      case 'media':
        return this.onMedia(msg);
      case 'media-failed':
        if (this.media && this.media.file === msg.file) this.media = null;
        break;
      case 'contacts': {
        const c = this.chat(msg.index);
        c.contacts.push(...msg.contacts);
        break;
      }
      case 'progress':
        if (this.current && this.current.index === msg.index) {
          this.current.phase = msg.phase;
          if (msg.read) this.current.read = msg.read;
          if (typeof msg.total === 'number') this.current.total = msg.total;
          else delete this.current.total;
        }
        this.state = msg.paused ? 'paused' : 'running';
        break;
      case 'chat-end':
        this.endChat(msg.index, msg.status, msg.reason, msg.notes, msg.detail);
        break;
      case 'end':
        this.endReason = msg.reason;
        this.detail = msg.detail || '';
        if (msg.reason === 'interface-changed') this.interfaceChanged = msg.detail || '';
        break;
    }
    this.onChange();
    return null;
  }

  private onMedia(msg: Extract<CsToOff, { t: 'media' }>): OffToCs | null {
    const c = this.chat(msg.index);
    if (!this.media || this.media.file !== msg.file || this.media.index !== msg.index) {
      this.media = { index: msg.index, file: msg.file, mime: msg.mime, chunks: [], bytes: 0, nextSeq: 0, broken: false };
    }
    const m = this.media;
    if (m.broken || msg.seq !== m.nextSeq) {
      // pedaço fora de ordem: a mídia inteira é descartada e o leitor fica sabendo
      m.broken = true;
      if (!msg.last) return null;
      this.media = null;
      return { t: 'media-ok', file: msg.file, ok: false, reason: 'out-of-order' };
    }
    const bytes = msg.b64 ? base64ToBytes(msg.b64) : new Uint8Array(0);
    m.chunks.push(bytes);
    m.bytes += bytes.length;
    m.nextSeq++;
    if (!msg.last) return null;
    this.media = null;
    // limites do formato .zip sem ZIP64 (o fflate em fluxo não grava ZIP64): 4 GiB e
    // 65.535 arquivos. Perto disso, a mídia fica de fora e o relatório explica.
    if (this.sink.bytes + m.bytes > ZIP_MAX_BYTES || this.zip.paths.size >= ZIP_MAX_ENTRIES) {
      this.zipLimit = true;
      return { t: 'media-ok', file: msg.file, ok: false, reason: 'zip-limit' };
    }
    const all = new Uint8Array(m.bytes);
    let at = 0;
    for (const part of m.chunks) {
      all.set(part, at);
      at += part.length;
    }
    m.chunks = [];
    const path = `${this.root}/${this.folderOf(c)}/${msg.file}`;
    try {
      this.zip.addBytes(path, all, false);
    } catch {
      return { t: 'media-ok', file: msg.file, ok: false, reason: 'zip-error' };
    }
    c.mediaSaved++;
    c.mediaBytes += all.length;
    this.onChange();
    return { t: 'media-ok', file: msg.file, ok: true };
  }

  private endChat(index: number, status: ChatStatus, reason: string, notes: ChatNotes | null, detail = ''): void {
    const c = this.chat(index);
    c.status = status;
    c.reason = reason;
    c.notes = notes;
    c.detail = String(detail || '').slice(0, 200);
    if (this.media && this.media.index === index) this.media = null;
    if (status === 'done' || status === 'partial') {
      if (this.request.kind === 'chats') this.writeChat(c, status === 'partial');
      else c.report = this.baseReport(c, c.contacts.length);
    } else {
      c.report = this.baseReport(c, 0);
      c.items.clear();
    }
    if (this.current && this.current.index === index) this.current = null;
  }

  private baseReport(c: ChatState, contacts: number): ChatSummaryReport {
    return {
      index: c.index, title: c.title, folder: c.folder, kind: c.kind, status: c.status, reason: c.reason,
      messages: 0, first: null, last: null, undated: 0, outOfRange: 0, mediaSaved: c.mediaSaved,
      missing: [], contacts, notes: c.notes, source: c.source, detail: c.detail,
    };
  }

  private writeChat(c: ChatState, incomplete: boolean): void {
    if (this.request.kind !== 'chats') return;
    const req = this.request;
    const tl = buildTimeline([...c.items.values()], { now: this.startedAt, langHint: this.langHint, from: req.from, to: req.to });
    // pelos dados internos cada mensagem já traz o autor: nada é herdado da anterior, e
    // quem não tem nome nem número aparece como desconhecido (um balão sem nome pareceria
    // continuação da pessoa de cima)
    fillAuthors(tl.messages, c.kind, c.title, c.source !== 'store');
    if (c.source === 'store' && c.kind === 'group') {
      for (const m of tl.messages) if (m.kind === 'msg' && !m.fromMe && !m.author) m.author = this.L.unknownAuthor;
    }
    const header: ChatHeader = {
      title: c.title,
      kind: c.kind,
      phone: c.phone,
      exportedAt: this.startedAt,
      from: req.from,
      to: req.to,
      incomplete,
      total: tl.messages.filter((m) => m.kind === 'msg').length,
    };
    const folder = this.folderOf(c);
    const base = `${this.root}/${folder}/${this.L.fileChat}`;
    if (req.formats.includes('html')) this.zip.addText(`${base}.html`, renderChatHtml(header, tl.messages, this.L, req.locale));
    if (req.formats.includes('json')) {
      this.zip.addText(`${base}.json`, renderChatJson(header, tl.messages, { undated: tl.undated, out_of_range: tl.outOfRange }));
    }
    if (req.formats.includes('xlsx')) this.zip.addBytes(`${base}.xlsx`, chatXlsx(tl.messages, this.L, req.locale), true);
    if (req.formats.includes('md')) this.zip.addText(`${base}.md`, renderChatMd(header, tl.messages, this.L, req.locale));
    const missing: MissingMedia[] = tl.messages
      .filter((m) => m.media && m.media.status !== 'saved')
      .map((m) => ({ when: m.date, timeText: m.timeText, type: m.type, status: m.media!.status, name: m.media!.name || '', reason: m.media!.reason }));
    c.report = {
      ...this.baseReport(c, 0),
      folder,
      messages: header.total,
      first: tl.first,
      last: tl.last,
      undated: tl.undated,
      outOfRange: tl.outOfRange,
      missing,
    };
    c.items.clear(); // libera a memória da conversa
  }

  snapshot(): JobSnapshot {
    const chats: ChatProgress[] = this.chats.map((c) => ({
      index: c.index,
      title: c.title,
      status: c.status,
      messages: c.report ? c.report.messages : c.items.size,
      mediaSaved: c.mediaSaved,
      mediaMissing: c.report ? c.report.missing.length : 0,
      contacts: c.contacts.length,
      reason: c.reason,
      detail: c.detail || undefined,
      source: c.source,
    }));
    return {
      id: this.id,
      kind: this.request.kind,
      tabId: this.tabId,
      state: this.state,
      startedAt: this.startedAt.getTime(),
      updatedAt: this.now().getTime(),
      total: this.chats.length,
      current: this.current ? { ...this.current } : null,
      chats,
      endReason: this.endReason,
      interfaceChanged: this.interfaceChanged,
      error: this.endReason === 'error' ? this.detail : '',
      output: null,
    };
  }

  /**
   * Fecha o trabalho e devolve o .zip. Pode ser chamado a qualquer momento: no fim
   * normal, ao cancelar, se a aba fechar ou se a interface mudar.
   */
  async finalize(reason?: EndReason, detail = ''): Promise<JobResult> {
    if (this.finished) throw new Error('trabalho já finalizado');
    this.state = 'finishing';
    if (!this.endReason) this.endReason = reason || 'done';
    if (detail && !this.detail) this.detail = detail;
    if (this.endReason === 'interface-changed' && !this.interfaceChanged) this.interfaceChanged = this.detail;
    this.media = null; // mídia pela metade não entra
    const cut = this.endReason === 'tab-closed' ? 'tab-closed' : this.endReason === 'cancelled' ? 'cancelled' : this.endReason;
    for (const c of this.chats) {
      if (c.status !== 'reading') continue;
      // conversa do meio: entrega o que já foi lido, marcada como incompleta
      if (this.request.kind === 'chats' ? c.items.size > 0 : c.contacts.length > 0) {
        this.endChat(c.index, 'partial', cut, c.notes || { unrendered: 0, olderLoads: 0, stop: 'cancelled', scrolls: 0 });
      } else {
        this.endChat(c.index, 'error', cut, c.notes);
      }
    }
    for (const c of this.chats) if (!c.report) c.report = this.baseReport(c, 0);

    const finishedAt = this.now();
    let contactsTotal: number | undefined;
    let contactsWithoutPhone: number | undefined;
    let vcfSkipped: number | undefined;
    if (this.request.kind === 'contacts') {
      const merged = mergeContacts(this.chats.flatMap((c) => (c.status === 'done' || c.status === 'partial' ? c.contacts : [])));
      contactsTotal = merged.length;
      contactsWithoutPhone = merged.filter((c) => !c.phone).length;
      const base = this.L.fileContacts;
      const f = this.request.formats;
      if (f.includes('xlsx')) this.zip.addBytes(`${base}.xlsx`, contactsXlsx(merged, this.L), true);
      if (f.includes('csv')) this.zip.addText(`${base}.csv`, contactsCsv(merged, this.L));
      if (f.includes('json')) this.zip.addText(`${base}.json`, contactsJson(merged, this.startedAt));
      if (f.includes('vcf')) {
        const vcf = contactsVcf(merged, this.L);
        vcfSkipped = vcf.skipped;
        this.zip.addText(`${base}.vcf`, vcf.text);
      }
    }
    const report = {
      request: this.request,
      exportedAt: this.startedAt,
      finishedAt,
      endReason: this.endReason,
      detail: this.detail,
      chats: this.chats.map((c) => c.report!),
      contactsTotal,
      contactsWithoutPhone,
      vcfSkipped,
      zipLimit: this.zipLimit,
    };
    const filename = zipName(this.request.kind === 'chats' ? 'backup-chats' : 'contatos-chats', this.startedAt);
    this.zip.addText(`${this.L.fileReport}.txt`, renderReportText(report));
    this.zip.addText(`${this.L.fileReport}.json`, renderReportJson(report));
    if (this.request.kind === 'chats') this.zip.addText(this.L.fileReadme, this.L.readme(filename));
    await this.zip.finish();
    this.finished = true;
    // "done" = terminou; o motivo do fim (cancelada, aba fechada, interface mudou) vai em endReason
    this.state = 'done';
    this.current = null;
    const blob = this.sink.toBlob();
    // nada exportado (ex.: todas puladas ou com erro): o painel explica, sem baixar um .zip vazio
    const exported = this.request.kind === 'chats'
      ? this.chats.filter((c) => c.status === 'done' || c.status === 'partial').length
      : contactsTotal || 0;
    const empty = exported === 0;
    const snapshot = this.snapshot();
    if (empty) snapshot.empty = true;
    return { blob, filename, snapshot, empty };
  }
}
