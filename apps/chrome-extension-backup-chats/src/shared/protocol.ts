// Mensagens entre as partes da extensão.
//
//   painel lateral ──(runtime)──▶ service worker ──(tabs)──▶ content script (aba do WhatsApp)
//                                       │                          │
//                                       ▼ (runtime)                │ porta "job:<id>"
//                                 documento offscreen ◀────────────┘
//
// O content script lê o WhatsApp Web (pelos dados internos, com a ponte src/page/bridge.ts,
// ou pela tela) e manda os dados direto ao documento offscreen, que monta o .zip. O
// service worker coordena e entrega o arquivo com chrome.downloads.

import type { ChatKind, ChatSummary, EndReason, ExportRequest, JobSnapshot, RawContact, RawItem } from './types';

export const PORT_PREFIX = 'job:';

export interface ChatNotes {
  /** Mensagens que a tela nunca desenhou (ficaram de fora). */
  unrendered: number;
  /** Quantas vezes o WhatsApp carregou mensagens mais antigas. */
  olderLoads: number;
  /**
   * Por que a leitura parou de subir: topo da conversa, início do período, limite,
   * carregamento travado, cancelamento ou, pelos dados internos, o WhatsApp parou de
   * trazer mensagens antigas sem confirmar que a conversa acabou (unconfirmed).
   */
  stop: 'top' | 'period' | 'limit' | 'stuck' | 'unconfirmed' | 'cancelled' | '';
  scrolls: number;
  /** Mensagens que os dados internos não deixaram ler (ficaram de fora). */
  unreadable?: number;
}

/** Content script → documento offscreen (pela porta). */
export type CsToOff =
  | { t: 'hello'; jobId: string; langHint: string }
  | { t: 'chat-begin'; index: number }
  | { t: 'chat-meta'; index: number; kind: ChatKind; phone: string; source?: 'store' | 'dom' }
  | { t: 'items'; index: number; items: RawItem[] }
  | { t: 'media'; index: number; file: string; mime: string; seq: number; last: boolean; b64: string }
  | { t: 'media-failed'; index: number; file: string }
  | { t: 'contacts'; index: number; contacts: RawContact[] }
  | { t: 'chat-end'; index: number; status: 'done' | 'partial' | 'skipped' | 'error'; reason: string; notes: ChatNotes; detail?: string }
  /** `total`: quantos itens a fase tem, quando se sabe (ex.: mídias a baixar). */
  | { t: 'progress'; index: number; phase: string; read: number; paused: boolean; total?: number }
  | { t: 'end'; reason: EndReason; detail: string };

/** Documento offscreen → content script (pela porta). */
export type OffToCs = { t: 'media-ok'; file: string; ok: boolean; reason?: string } | { t: 'abort' };

/** Mensagens de runtime (painel, service worker, offscreen). */
export type RuntimeMsg =
  | { type: 'start-job'; tabId: number; request: ExportRequest }
  | { type: 'cancel-job' }
  | { type: 'clear-job' }
  | { type: 'show-download' }
  | { type: 'off-init'; jobId: string; tabId: number; request: ExportRequest }
  | { type: 'off-abort'; jobId: string; reason: EndReason; detail: string }
  | { type: 'off-revoke'; jobId: string }
  | { type: 'off-discard'; jobId: string }
  | { type: 'job-snapshot'; snapshot: JobSnapshot }
  | { type: 'job-output'; jobId: string; url: string; filename: string; bytes: number; snapshot: JobSnapshot }
  | { type: 'job-empty'; jobId: string; snapshot: JobSnapshot }
  | { type: 'job-failed'; jobId: string; error: string; snapshot: JobSnapshot | null };

/** Painel lateral ou service worker → content script (chrome.tabs.sendMessage). */
export type TabMsg =
  | { type: 'cs-status' }
  | { type: 'cs-list-chats' }
  | { type: 'cs-run'; jobId: string; request: ExportRequest }
  | { type: 'cs-cancel'; jobId: string }
  | { type: 'cs-diag' };

export type AppState = 'ready' | 'logged-out' | 'loading' | 'interface-changed' | 'busy';

export interface StatusReply {
  ok: true;
  state: AppState;
  /** Partes da interface não reconhecidas (quando state = interface-changed). */
  missing: string[];
  adapterVersion: string;
  jobId: string | null;
}

export interface ListReply {
  ok: boolean;
  state: AppState;
  missing: string[];
  chats: ChatSummary[];
  /** De onde a lista veio: dados internos do WhatsApp Web ou tela (modo de reserva). */
  source?: 'store' | 'dom';
  error?: string;
}
