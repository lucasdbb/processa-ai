// Tipos da ponte com os dados internos do WhatsApp Web.
//
//   src/page/bridge.ts (mundo MAIN, junto do JavaScript da página)
//        ▲  window.postMessage (só dados, nunca comandos de escrita)
//        ▼
//   src/content/store.ts (content script, mundo isolado)
//
// A ponte só lê o que o WhatsApp Web já guarda na memória do navegador: conversas,
// mensagens, contatos e mídias. Nunca envia, apaga, encaminha nem marca nada.

export const BRIDGE_IN = 'backup-chats:cs';
export const BRIDGE_OUT = 'backup-chats:page';
/** Igual à versão do manifest (conferido nos testes). */
export const BRIDGE_VERSION = '1.2.0';

export interface StoreHello {
  version: string;
  /** Versão do WhatsApp Web (window.Debug.VERSION), quando a página informa. */
  wa: string | null;
  /** A lista interna de conversas foi encontrada. */
  store: boolean;
  /** Quais partes internas foram encontradas (só sim/não, para o diagnóstico). */
  modules: Record<string, boolean>;
}

export interface StoreChat {
  /** Identificador interno da conversa (ex.: 5511999990000@c.us, 1203...@g.us). */
  id: string;
  title: string;
  kind: 'individual' | 'group' | 'unknown';
  /** Mensagens não lidas; -1 = marcada como não lida à mão; 0 = lida. */
  unread: number;
  archived: boolean;
  pinned: boolean;
  /** Última atividade, em segundos (0 = desconhecida). */
  t: number;
}

export interface StoreChatInfo {
  id: string;
  title: string;
  kind: 'individual' | 'group' | 'unknown';
  /** Só dígitos, com código do país; '' quando não há número (grupos, número oculto). */
  phone: string;
  members: number;
}

export interface StoreLoad {
  ok: boolean;
  /**
   * Por que não carregou:
   * - sem-carregador: a função do WhatsApp não existe nesta versão;
   * - carregador-incompativel: nenhuma forma de chamar a função funcionou;
   * - carregador-com-erro: a forma que funcionava deu erro (ex.: sem internet);
   * - carregador-lento: a carga passou do prazo (continua; o próximo pedido espera por ela);
   * - whatsapp-carregando: o próprio WhatsApp está carregando esta conversa;
   * - conversa-sumiu: a conversa não está mais nos dados.
   */
  reason?: string;
  /** Mensagens que entraram na conversa durante este pedido (só informativo). */
  added: number;
  total: number;
  /** O WhatsApp diz que não há mensagens mais antigas neste aparelho. */
  noEarlier: boolean;
  /** Data (segundos) da mensagem mais antiga carregada. */
  oldest: number | null;
}

export interface StoreMsg {
  id: string;
  /** Data e hora exatas, em segundos. */
  t: number;
  fromMe: boolean;
  /** Tipo interno do WhatsApp (chat, image, ptt, document, revoked, gp2...). */
  type: string;
  subtype: string;
  /** Nome de quem mandou (em grupos), como o WhatsApp mostra; '' em mensagens suas. */
  author: string;
  authorPhone: string;
  body: string;
  caption: string;
  filename: string;
  mime: string;
  size: number;
  duration: number;
  /** A mensagem tem arquivo de mídia. */
  media: boolean;
  viewOnce: boolean;
  gif: boolean;
  quoted: string;
  quotedAuthor: string;
  /** A mensagem respondida é sua. */
  quotedMe: boolean;
  lat: number | null;
  lng: number | null;
  loc: string;
  /** Nomes dos contatos compartilhados (cartões de contato). */
  vcards: string[];
  pollName: string;
  pollOptions: string[];
  videoCall: boolean;
  /** Pessoas citadas em avisos de grupo (adicionou, removeu...), na ordem do WhatsApp. */
  recipients: StoreRecipient[];
  /** Aviso de grupo sobre quem o fez (entrou, saiu): a única pessoa citada é o autor. */
  selfAction: boolean;
  forwarded: boolean;
  edited: boolean;
}

export interface StoreRecipient {
  /** Nome como o WhatsApp mostra, ou +número; '' quando não há nenhum dos dois. */
  name: string;
  /** É a conta conectada ("você"). */
  me: boolean;
}

/** Uma página de mensagens, em ordem cronológica. */
export interface StoreMsgs {
  /** Quantas mensagens a conversa tem na memória agora (incluindo as que não são exportadas). */
  total: number;
  /** Posição da primeira mensagem desta página na conversa. */
  start: number;
  /** Identificador da primeira mensagem desta página ('' se a página está vazia): o próximo pedido "antes de" usa este. */
  firstId: string;
  msgs: StoreMsg[];
  /** Identificadores das mensagens desta página que não puderam ser lidas. */
  failedIds: string[];
  /** A mensagem de referência (before) não está mais na conversa. */
  anchorMissing?: boolean;
}

/** Uma página do histórico lida do banco local do WhatsApp Web (mensagens antes de uma referência). */
export interface StoreHistory {
  /**
   * O banco local respondeu. false: sem a função nesta versão (sem-banco, sem-chave),
   * referência não encontrada, erro ou lentidão: a leitura segue pelo carregador.
   */
  ok: boolean;
  reason?: string;
  /** Em ordem cronológica. */
  msgs: StoreMsg[];
  failedIds: string[];
  /** A mais antiga desta página: a referência do próximo pedido. */
  oldestId: string;
  /** Quantas vieram (inclusive as que não são exportadas). 0 com ok: não há nada antes. */
  count: number;
}

export type StoreMedia =
  | { ok: true; data: ArrayBuffer; mime: string; name: string }
  | { ok: false; status: 'unavailable' | 'not-loaded'; reason: string };

export interface StoreMember {
  phone: string;
  name: string;
  admin: boolean;
  me: boolean;
}

export interface StoreMembers {
  members: StoreMember[];
  /** O WhatsApp precisou buscar a lista de membros (não estava na memória). */
  fetched: boolean;
}

export type BridgeRequest =
  | { type: 'hello' }
  | { type: 'chats' }
  | { type: 'chat'; id: string }
  | { type: 'load'; id: string }
  /**
   * Mensagens: `before` = as que vêm imediatamente antes desta (para trás);
   * `latest` = as mais recentes; senão, a partir da posição `from`.
   */
  | { type: 'msgs'; id: string; count: number; from?: number; before?: string; latest?: boolean }
  /** Mensagens antes de `before`, do banco local (msgFindBefore). */
  | { type: 'history'; id: string; before: string; count: number }
  | { type: 'media'; id: string; msg: string; maxBytes: number }
  | { type: 'members'; id: string }
  | { type: 'diag' };

export interface BridgeEnvelope {
  source: typeof BRIDGE_IN;
  reqId: string;
  req: BridgeRequest;
}

export interface BridgeReply {
  source: typeof BRIDGE_OUT;
  reqId: string;
  ok: boolean;
  result?: unknown;
  error?: string;
}
