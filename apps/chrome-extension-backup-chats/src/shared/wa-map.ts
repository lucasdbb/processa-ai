// Converte uma mensagem lida dos dados internos do WhatsApp Web (StoreMsg, vinda da
// ponte em src/page/bridge.ts) no item que a exportação usa (RawItem). Puro: roda no
// content script e nos testes em Node.
//
// Tipos internos (nomes conferidos no whatsapp-web.js 1.34.8, src/util/Constants.js):
// chat, image, video, ptv, audio, ptt, document, sticker, location, vcard, multi_vcard,
// poll_creation, revoked, call_log, ciphertext, gp2 (avisos de grupo, com subtipos add,
// invite, remove, leave, promote, demote, subject, description, picture, announce,
// restrict), notification_template, e2e_notification.

import type { StoreMsg, StoreRecipient } from './store-types';
import type { Locale, MessageType, RawItem } from './types';

const TYPES: Record<string, MessageType> = {
  chat: 'text',
  image: 'image',
  video: 'video',
  ptv: 'video',
  audio: 'audio',
  ptt: 'voice',
  document: 'document',
  sticker: 'sticker',
  location: 'location',
  live_location: 'location',
  vcard: 'contact',
  multi_vcard: 'contact',
  poll_creation: 'poll',
  revoked: 'deleted',
};

/** Tipos com arquivo de mídia. */
export const MEDIA_TYPES: ReadonlySet<MessageType> = new Set(['image', 'video', 'gif', 'audio', 'voice', 'document', 'sticker']);

const T = {
  'pt-BR': {
    you: 'Você',
    youObj: 'você',
    someone: 'Alguém',
    someoneObj: 'alguém',
    and: ' e ',
    people: (n: number) => `${n} pessoas`,
    others: (n: number) => (n === 1 ? 'mais 1 pessoa' : `mais ${n} pessoas`),
    e2e: 'As mensagens e as ligações são protegidas com a criptografia de ponta a ponta.',
    created: (a: string, s: string) => (s ? `${a} criou o grupo "${s}"` : `${a} criou o grupo`),
    added: (a: string, r: string) => `${a} adicionou ${r}`,
    joined: (r: string) => `${r} entrou no grupo`,
    invite: (r: string) => `${r} entrou usando o link de convite deste grupo`,
    removed: (a: string, r: string) => `${a} removeu ${r}`,
    left: (r: string) => `${r} saiu`,
    promoted: (a: string, r: string) => `${a} tornou ${r} admin do grupo`,
    demoted: (a: string, r: string) => `${a} tirou ${r} da função de admin`,
    subject: (a: string, s: string) => `${a} mudou o nome do grupo para "${s}"`,
    description: (a: string) => `${a} mudou a descrição do grupo`,
    picture: (a: string) => `${a} mudou a imagem do grupo`,
    settings: (a: string) => `${a} mudou as configurações do grupo`,
    groupNotice: 'Aviso do grupo',
    notice: 'Aviso do WhatsApp',
    voiceCall: 'Chamada de voz',
    videoCall: 'Chamada de vídeo',
    pending: 'Mensagem ainda não recebida neste aparelho (o WhatsApp mostra "Aguardando mensagem").',
    unsupported: 'Mensagem de um tipo que esta versão não exporta',
    map: 'Mapa',
  },
  en: {
    you: 'You',
    youObj: 'you',
    someone: 'Someone',
    someoneObj: 'someone',
    and: ' and ',
    people: (n: number) => `${n} people`,
    others: (n: number) => (n === 1 ? '1 other' : `${n} others`),
    e2e: 'Messages and calls are end-to-end encrypted.',
    created: (a: string, s: string) => (s ? `${a} created group "${s}"` : `${a} created this group`),
    added: (a: string, r: string) => `${a} added ${r}`,
    joined: (r: string) => `${r} joined`,
    invite: (r: string) => `${r} joined using this group's invite link`,
    removed: (a: string, r: string) => `${a} removed ${r}`,
    left: (r: string) => `${r} left`,
    promoted: (a: string, r: string) => `${a} made ${r} a group admin`,
    demoted: (a: string, r: string) => `${a} dismissed ${r} as admin`,
    subject: (a: string, s: string) => `${a} changed the group name to "${s}"`,
    description: (a: string) => `${a} changed the group description`,
    picture: (a: string) => `${a} changed the group icon`,
    settings: (a: string) => `${a} changed the group settings`,
    groupNotice: 'Group notice',
    notice: 'WhatsApp notice',
    voiceCall: 'Voice call',
    videoCall: 'Video call',
    pending: 'Message not yet received on this device (WhatsApp shows "Waiting for this message").',
    unsupported: 'Message of a type this version does not export',
    map: 'Map',
  },
};

function joinNames(list: string[], locale: Locale): string {
  if (list.length <= 1) return list[0] || '';
  return `${list.slice(0, -1).join(', ')}${T[locale].and}${list[list.length - 1]}`;
}

/**
 * Pessoas citadas num aviso de grupo. Quem não tem nome nem número continua contado
 * ("Ana, Bruno e mais 2 pessoas"); nenhum conhecido = "alguém" ou "3 pessoas".
 * `subject`: início da frase ("Alguém entrou") ou complemento ("adicionou alguém").
 */
function people(list: StoreRecipient[], locale: Locale, subject: boolean): string {
  const t = T[locale];
  const named = list.map((r) => (r.me ? (subject ? t.you : t.youObj) : r.name)).filter(Boolean);
  const unknown = list.length - named.length;
  if (!named.length) return unknown > 1 ? t.people(unknown) : subject ? t.someone : t.someoneObj;
  return joinNames(unknown ? [...named, t.others(unknown)] : named, locale);
}

/** Texto de um aviso de grupo (gp2). */
function groupNotice(m: StoreMsg, locale: Locale): string {
  const t = T[locale];
  const author = m.fromMe ? t.you : m.author || t.someone;
  const object = people(m.recipients, locale, false);
  const subject = m.recipients.length ? people(m.recipients, locale, true) : author;
  // "entrou"/"saiu" só quando a única pessoa citada é o próprio autor (a ponte compara
  // os identificadores); sem ninguém citado, não dá para saber
  const self = m.selfAction === true;
  switch (m.subtype) {
    case 'create':
      return t.created(author, m.body);
    case 'add':
      return self ? t.joined(author) : t.added(author, object);
    case 'invite':
    case 'linked_group_join':
      return t.invite(subject);
    case 'remove':
      return self ? t.left(author) : t.removed(author, object);
    case 'leave':
      return t.left(subject);
    case 'promote':
      return t.promoted(author, object);
    case 'demote':
      return t.demoted(author, object);
    case 'subject':
      return t.subject(author, m.body);
    case 'description':
      return t.description(author);
    case 'picture':
      return t.picture(author);
    case 'announce':
    case 'restrict':
    case 'ephemeral':
    case 'membership_approval_mode':
      return t.settings(author);
    default:
      return t.groupNotice;
  }
}

function locationText(m: StoreMsg, locale: Locale): string {
  const parts: string[] = [];
  if (m.loc) parts.push(m.loc);
  if (m.lat !== null && m.lng !== null) parts.push(`${T[locale].map}: https://maps.google.com/?q=${m.lat},${m.lng}`);
  return parts.join('\n');
}

/**
 * RawItem de uma mensagem interna; null para o que não aparece na conversa (ex.:
 * avisos técnicos de segurança). `order` é a posição cronológica.
 * A mídia (arquivo) é resolvida depois, pelo leitor.
 */
export function mapStoreMsg(m: StoreMsg, order: number, locale: Locale): RawItem | null {
  const t = T[locale];
  const base = {
    key: m.id || `t${m.t}-${order}`,
    order,
    fromMe: m.fromMe,
    author: m.fromMe ? '' : m.author,
    time: '',
    prePlain: '',
    quoted: '',
    ts: m.t > 0 ? m.t * 1000 : undefined,
    authorPhone: m.fromMe ? undefined : m.authorPhone || undefined,
    forwarded: m.forwarded || undefined,
    edited: m.edited || undefined,
  };
  const system = (text: string): RawItem => ({ ...base, kind: 'system', fromMe: false, author: '', type: 'system', text });

  switch (m.type) {
    case 'gp2':
    case 'group_notification':
      return system(groupNotice(m, locale));
    case 'e2e_notification':
      // só o aviso de criptografia do começo da conversa; os demais são técnicos
      return m.subtype === 'encrypt' || m.subtype === 'encrypt_now' || !m.subtype ? system(t.e2e) : null;
    case 'notification_template':
    case 'notification':
    case 'broadcast_notification':
      return system(m.body || t.notice);
    case 'call_log':
      return system(m.videoCall ? t.videoCall : t.voiceCall);
    case 'ciphertext':
      return { ...base, kind: 'msg', type: 'unknown', text: t.pending };
    default:
      break;
  }

  let type: MessageType = TYPES[m.type] || (m.body || m.caption ? 'text' : 'unknown');
  if (type === 'video' && m.gif) type = 'gif';
  let text = '';
  switch (type) {
    case 'text':
      text = m.body || m.caption;
      break;
    case 'location':
      text = locationText(m, locale);
      break;
    case 'contact':
      text = m.vcards.join(', ');
      break;
    case 'poll':
      text = [m.pollName, ...m.pollOptions.map((o) => `- ${o}`)].filter(Boolean).join('\n');
      break;
    case 'deleted':
      text = '';
      break;
    case 'unknown':
      text = t.unsupported;
      break;
    default:
      // mídias: a legenda é o texto
      text = m.caption;
  }
  const quotedWho = m.quotedMe ? t.you : m.quotedAuthor;
  const quoted = m.quoted ? (quotedWho ? `${quotedWho}\n${m.quoted}` : m.quoted) : '';
  return { ...base, kind: 'msg', type, text, quoted };
}

/** A mensagem tem arquivo que pode ir para o .zip? */
export function hasMediaFile(m: StoreMsg, item: RawItem): boolean {
  return MEDIA_TYPES.has(item.type) && m.media;
}
