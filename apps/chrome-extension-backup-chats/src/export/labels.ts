// Textos dos arquivos exportados (HTML, planilhas, relatório). Ficam aqui, e não em
// _locales, porque a exportação roda no documento offscreen, que só tem acesso a
// chrome.runtime (sem chrome.i18n), e porque assim os testes rodam em Node.

import type { Locale, MediaStatus, MessageType } from '../shared/types';

export interface Labels {
  appName: string;
  disclaimer: string;
  you: string;
  /** Autor de mensagem de grupo sem nome nem número nos dados do WhatsApp Web. */
  unknownAuthor: string;
  folderChats: string;
  folderMedia: string;
  fileChat: string;
  fileReport: string;
  fileReadme: string;
  fileContacts: string;
  exportedAt: string;
  period: string;
  periodAll: string;
  periodFrom: string;
  periodTo: string;
  messagesCount: string;
  group: string;
  individual: string;
  unknownKind: string;
  incomplete: string;
  undated: string;
  types: Record<MessageType, string>;
  media: Record<MediaStatus, string>;
  /** Motivo específico de uma mídia não salva (vale mais que o texto da situação). */
  mediaReasons: Record<string, string>;
  openFile: string;
  deleted: string;
  /** Marcas de mensagem encaminhada e editada (Markdown). */
  forwarded: string;
  edited: string;
  quoted: string;
  sheetMessages: string;
  sheetContacts: string;
  colDate: string;
  colTime: string;
  colIso: string;
  colAuthor: string;
  colFromMe: string;
  colType: string;
  colText: string;
  colQuoted: string;
  colMediaFile: string;
  colMediaStatus: string;
  colName: string;
  colPhone: string;
  colSources: string;
  colSourceKind: string;
  colRole: string;
  yes: string;
  no: string;
  roleAdmin: string;
  roleMember: string;
  kindBoth: string;
  truncated: string;
  readme: (zipName: string) => string;
}

const ptBR: Labels = {
  appName: 'Backup de Chats para WA',
  disclaimer: 'Extensão independente, sem vínculo com o WhatsApp ou com a Meta.',
  you: 'Você',
  unknownAuthor: 'Contato sem nome',
  folderChats: 'conversas',
  folderMedia: 'midias',
  fileChat: 'conversa',
  fileReport: 'relatorio',
  fileReadme: 'LEIA-ME.txt',
  fileContacts: 'contatos',
  exportedAt: 'Exportado em',
  period: 'Período',
  periodAll: 'todo o histórico carregado',
  periodFrom: 'de',
  periodTo: 'até',
  messagesCount: 'mensagens',
  group: 'Grupo',
  individual: 'Conversa individual',
  unknownKind: 'Conversa',
  incomplete: 'Esta conversa está incompleta: o motivo está no relatório da exportação.',
  undated: 'sem data',
  types: {
    text: 'Texto', image: 'Imagem', video: 'Vídeo', gif: 'GIF', audio: 'Áudio', voice: 'Mensagem de voz',
    document: 'Documento', sticker: 'Figurinha', location: 'Localização', contact: 'Contato', poll: 'Enquete',
    deleted: 'Mensagem apagada', system: 'Aviso', unknown: 'Outro',
  },
  media: {
    saved: 'salva',
    unavailable: 'indisponível (expirou ou foi apagada)',
    'not-loaded': 'não carregada pelo WhatsApp Web',
    'thumbnail-only': 'só a miniatura estava disponível',
    skipped: 'não incluída (opção desligada)',
  },
  mediaReasons: {
    'view-once': 'visualização única: o WhatsApp não deixa salvar',
    'too-large': 'grande demais para o .zip (mais de 256 MB)',
    expired: 'indisponível: expirou ou foi apagada do servidor do WhatsApp',
    'download-slow': 'o download pelo WhatsApp Web demorou demais',
    'download-failed': 'o WhatsApp Web não conseguiu baixar o arquivo',
    'message-gone': 'a mensagem não estava mais no WhatsApp Web',
    pending: 'não baixada: a exportação parou antes',
    cancelled: 'não baixada: a exportação foi cancelada antes',
    'not-in-zip': 'não entrou no .zip',
  },
  openFile: 'Abrir arquivo',
  deleted: 'Mensagem apagada',
  forwarded: 'encaminhada',
  edited: 'editada',
  quoted: 'Resposta a',
  sheetMessages: 'Mensagens',
  sheetContacts: 'Contatos',
  colDate: 'Data',
  colTime: 'Hora',
  colIso: 'Data e hora (ISO)',
  colAuthor: 'Autor',
  colFromMe: 'Enviada por você',
  colType: 'Tipo',
  colText: 'Mensagem',
  colQuoted: 'Resposta a',
  colMediaFile: 'Arquivo de mídia',
  colMediaStatus: 'Situação da mídia',
  colName: 'Nome',
  colPhone: 'Telefone',
  colSources: 'Conversas de origem',
  colSourceKind: 'Tipo de origem',
  colRole: 'Função no grupo',
  yes: 'sim',
  no: 'não',
  roleAdmin: 'admin',
  roleMember: 'membro',
  kindBoth: 'individual e grupo',
  truncated: '[texto cortado: o Excel aceita até 32.767 caracteres por célula; o texto completo está no HTML e no JSON]',
  readme: (zipName) => [
    `${zipName}`,
    '',
    'Backup feito pela extensão Backup de Chats para WA, no seu próprio computador.',
    'Nada foi enviado para servidores.',
    '',
    'Como abrir:',
    '- Extraia o .zip inteiro antes de abrir os arquivos (as mídias ficam ao lado das conversas).',
    '- conversa.html: abre no navegador, com o visual de chat e as mídias.',
    '- conversa.xlsx: abre no Excel, Google Planilhas ou LibreOffice.',
    '- conversa.json: dados estruturados para outros programas.',
    '- conversa.md: texto em Markdown, para editores de notas, documentos ou uma IA.',
    '- relatorio.txt: o que foi exportado, o que ficou de fora e por quê.',
    '',
    'Extensão independente, sem vínculo com o WhatsApp ou com a Meta.',
    'Respeite a privacidade das pessoas nas conversas e a LGPD ao guardar ou compartilhar estes dados.',
    '',
  ].join('\r\n'),
};

const en: Labels = {
  appName: 'Chat Backup for WA',
  disclaimer: 'Independent extension, not affiliated with WhatsApp or Meta.',
  you: 'You',
  unknownAuthor: 'Unnamed contact',
  folderChats: 'chats',
  folderMedia: 'media',
  fileChat: 'chat',
  fileReport: 'report',
  fileReadme: 'README.txt',
  fileContacts: 'contacts',
  exportedAt: 'Exported on',
  period: 'Period',
  periodAll: 'all loaded history',
  periodFrom: 'from',
  periodTo: 'to',
  messagesCount: 'messages',
  group: 'Group',
  individual: 'Individual chat',
  unknownKind: 'Chat',
  incomplete: 'This chat is incomplete: the reason is in the export report.',
  undated: 'no date',
  types: {
    text: 'Text', image: 'Image', video: 'Video', gif: 'GIF', audio: 'Audio', voice: 'Voice message',
    document: 'Document', sticker: 'Sticker', location: 'Location', contact: 'Contact', poll: 'Poll',
    deleted: 'Deleted message', system: 'Notice', unknown: 'Other',
  },
  media: {
    saved: 'saved',
    unavailable: 'unavailable (expired or deleted)',
    'not-loaded': 'not loaded by WhatsApp Web',
    'thumbnail-only': 'only the thumbnail was available',
    skipped: 'not included (option off)',
  },
  mediaReasons: {
    'view-once': 'view once: WhatsApp does not allow saving it',
    'too-large': 'too large for the .zip (over 256 MB)',
    expired: 'unavailable: expired or deleted from the WhatsApp server',
    'download-slow': 'the download through WhatsApp Web took too long',
    'download-failed': 'WhatsApp Web could not download the file',
    'message-gone': 'the message was no longer in WhatsApp Web',
    pending: 'not downloaded: the export stopped before',
    cancelled: 'not downloaded: the export was cancelled before',
    'not-in-zip': 'did not make it into the .zip',
  },
  openFile: 'Open file',
  deleted: 'Deleted message',
  forwarded: 'forwarded',
  edited: 'edited',
  quoted: 'Reply to',
  sheetMessages: 'Messages',
  sheetContacts: 'Contacts',
  colDate: 'Date',
  colTime: 'Time',
  colIso: 'Date and time (ISO)',
  colAuthor: 'Author',
  colFromMe: 'Sent by you',
  colType: 'Type',
  colText: 'Message',
  colQuoted: 'Reply to',
  colMediaFile: 'Media file',
  colMediaStatus: 'Media status',
  colName: 'Name',
  colPhone: 'Phone',
  colSources: 'Source chats',
  colSourceKind: 'Source type',
  colRole: 'Group role',
  yes: 'yes',
  no: 'no',
  roleAdmin: 'admin',
  roleMember: 'member',
  kindBoth: 'individual and group',
  truncated: '[text cut: Excel takes up to 32,767 characters per cell; the full text is in the HTML and JSON]',
  readme: (zipName) => [
    `${zipName}`,
    '',
    'Backup made by the Chat Backup for WA extension, on your own computer.',
    'Nothing was sent to any server.',
    '',
    'How to open:',
    '- Extract the whole .zip before opening the files (media sits next to each chat).',
    '- chat.html: opens in the browser, with a chat look and the media.',
    '- chat.xlsx: opens in Excel, Google Sheets or LibreOffice.',
    '- chat.json: structured data for other programs.',
    '- chat.md: Markdown text, for note editors, documents or an AI.',
    '- report.txt: what was exported, what was left out and why.',
    '',
    'Independent extension, not affiliated with WhatsApp or Meta.',
    'Respect the privacy of the people in these chats and data protection laws when storing or sharing this data.',
    '',
  ].join('\r\n'),
};

export function labelsFor(locale: Locale): Labels {
  return locale === 'en' ? en : ptBR;
}

/** Data e hora no idioma da exportação. */
export function formatDateTime(date: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }).format(date);
}

export function formatDate(date: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit', year: 'numeric' }).format(date);
}

export function formatTime(date: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(date);
}

/** Texto da situação de uma mídia, com o motivo específico quando houver. */
export function mediaStatusText(L: Labels, media: { status: MediaStatus; reason?: string }): string {
  return (media.reason && L.mediaReasons[media.reason]) || L.media[media.status] || '';
}
