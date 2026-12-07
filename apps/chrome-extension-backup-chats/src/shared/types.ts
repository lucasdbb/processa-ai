// Tipos compartilhados entre o content script (leitura), o documento offscreen
// (exportação), o service worker e o painel lateral.

export type ChatKind = 'individual' | 'group' | 'unknown';

/** Uma conversa da lista do WhatsApp Web, como o painel mostra. */
export interface ChatSummary {
  /** Identificador local: título + posição na lista (dois contatos podem ter o mesmo nome). */
  key: string;
  title: string;
  /** Quantas conversas com este mesmo título aparecem antes desta na lista (0 = a primeira). */
  dupIndex: number;
  unread: boolean;
  kind: ChatKind;
  /** Texto de data/hora da última atividade, como a lista mostra ("14:05", "Ontem"). */
  lastActivity: string;
  /** Posição vertical na lista quando ela foi lida (para achar a conversa sem rolar tudo). */
  offset: number;
  /** Quantas conversas da lista têm este mesmo nome (sem diferenciar acento e maiúscula). */
  dupTotal: number;
  /**
   * De onde a conversa veio: dos dados internos do WhatsApp Web (lidos sem abrir a
   * conversa) ou da tela (modo de reserva, que precisa abrir a conversa).
   */
  source: 'store' | 'dom';
  /** Identificador interno da conversa (só quando source = store). */
  id?: string;
  /** Mensagens não lidas (-1 = marcada como não lida à mão). */
  unreadCount?: number;
  archived?: boolean;
  /** Última atividade, em segundos (só quando source = store). */
  lastTs?: number;
}

/** Formatos aceitos (o service worker recusa qualquer outro). */
export const CHAT_FORMATS = ['html', 'xlsx', 'json', 'md'] as const;
export const CONTACT_FORMATS = ['xlsx', 'csv', 'json', 'vcf'] as const;
export type ChatFormat = (typeof CHAT_FORMATS)[number];
export type ContactFormat = (typeof CONTACT_FORMATS)[number];
export type PaceName = 'calmo' | 'normal' | 'rapido';
export type Locale = 'pt-BR' | 'en';

export interface ChatsRequest {
  kind: 'chats';
  chats: ChatSummary[];
  formats: ChatFormat[];
  includeMedia: boolean;
  /** Período em datas locais AAAA-MM-DD; null = sem limite. */
  from: string | null;
  to: string | null;
  pace: PaceName;
  locale: Locale;
}

export interface ContactsRequest {
  kind: 'contacts';
  chats: ChatSummary[];
  formats: ContactFormat[];
  pace: PaceName;
  locale: Locale;
}

export type ExportRequest = ChatsRequest | ContactsRequest;

export type MessageType =
  | 'text' | 'image' | 'video' | 'gif' | 'audio' | 'voice' | 'document' | 'sticker'
  | 'location' | 'contact' | 'poll' | 'deleted' | 'system' | 'unknown';

export type MediaStatus =
  | 'saved'          // arquivo salvo no .zip
  | 'unavailable'    // a interface mostrou a mídia, mas o arquivo não pôde ser lido (expirou, apagada)
  | 'not-loaded'     // o WhatsApp Web não tinha carregado o arquivo (ex.: vídeo nunca aberto)
  | 'thumbnail-only' // só a miniatura borrada estava na tela
  | 'skipped';       // "incluir mídias" desligado

export interface RawMedia {
  status: MediaStatus;
  /** Caminho relativo à pasta da conversa, ex.: "midias/imagem-0001.jpg". */
  file?: string;
  mime?: string;
  /** Nome original do documento, quando a tela mostra. */
  name?: string;
  bytes?: number;
  /** Por que a mídia não veio (view-once, too-large, expired, fetch-failed...). */
  reason?: string;
}

/** Um item lido da conversa, ainda sem data resolvida. */
export interface RawItem {
  key: string;
  /** Posição relativa na conversa (maior = mais recente). Pode ser fracionária. */
  order: number;
  kind: 'msg' | 'divider' | 'system';
  fromMe: boolean;
  author: string;
  /** Hora como a tela mostra ("14:05", "2:05 PM"); '' se não houver. */
  time: string;
  /** Valor bruto de data-pre-plain-text, ex.: "[14:05, 07/12/2026] Ana: ". */
  prePlain: string;
  text: string;
  type: MessageType;
  quoted: string;
  media?: RawMedia;
  /**
   * Separador de dia relativo ("Hoje", "Ontem", dia da semana) já convertido em
   * AAAA-MM-DD na hora em que foi lido, para a data não mudar se a exportação passar
   * da meia-noite.
   */
  day?: string;
  /** Data e hora exatas em milissegundos (dados internos do WhatsApp Web). Vale mais que a tela. */
  ts?: number;
  /** Número de quem mandou (só dígitos), quando conhecido. */
  authorPhone?: string;
  forwarded?: boolean;
  edited?: boolean;
}

export type MemberRole = 'admin' | 'member';

/** Um contato como lido de uma conversa (antes de juntar repetidos). */
export interface RawContact {
  name: string;
  /** Só dígitos, com código do país; '' quando a tela não mostra o número. */
  phone: string;
  source: string;
  sourceKind: 'individual' | 'group';
  role: MemberRole | '';
}

export type ChatStatus = 'pending' | 'reading' | 'done' | 'partial' | 'skipped' | 'error';

export interface ChatProgress {
  index: number;
  title: string;
  status: ChatStatus;
  messages: number;
  mediaSaved: number;
  mediaMissing: number;
  contacts: number;
  /** Código do motivo (pulada, erro ou incompleta). */
  reason: string;
  /** Detalhe técnico do erro, sem conteúdo das conversas (vai para o relatório e o diagnóstico). */
  detail?: string;
  /** Como a conversa foi lida: dados internos (sem abrir) ou tela. */
  source?: 'store' | 'dom';
}

export type JobState = 'starting' | 'running' | 'paused' | 'finishing' | 'done' | 'failed';

export type EndReason = 'done' | 'cancelled' | 'tab-closed' | 'interface-changed' | 'error';

export interface JobSnapshot {
  id: string;
  kind: 'chats' | 'contacts';
  tabId: number;
  state: JobState;
  startedAt: number;
  updatedAt: number;
  total: number;
  current: { index: number; title: string; phase: string; read: number; total?: number } | null;
  chats: ChatProgress[];
  endReason: EndReason | null;
  /** Detalhe técnico quando a interface do WhatsApp mudou (qual parte não foi reconhecida). */
  interfaceChanged: string;
  error: string;
  output: { filename: string; bytes: number; downloadId: number | null; state: 'pending' | 'saving' | 'saved' | 'failed'; error: string } | null;
  /** Terminou sem nada para salvar (nenhuma conversa ou contato exportado): não há .zip. */
  empty?: boolean;
}
