// conversa.json: dados estruturados, com chaves em inglês (estáveis em qualquer
// idioma da interface). Gerado em pedaços: uma mensagem por linha.

import { localIso } from '../shared/parse';
import type { ChatHeader } from './html';
import type { Message } from './timeline';

export const CHAT_JSON_FORMAT = 'chat-backup/1';

function messageJson(m: Message): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: m.key,
    kind: m.kind,
    timestamp: m.date ? localIso(m.date) : null,
    from_me: m.fromMe,
    author: m.author || null,
    type: m.type,
    text: m.text,
  };
  if (!m.date && m.timeText) out.time_text = m.timeText;
  if (m.authorPhone) out.author_phone = m.authorPhone;
  if (m.forwarded) out.forwarded = true;
  if (m.edited) out.edited = true;
  if (m.quoted) out.quoted_text = m.quoted;
  if (m.media) {
    out.media = {
      status: m.media.status,
      file: m.media.file || null,
      mime: m.media.mime || null,
      name: m.media.name || null,
      bytes: m.media.bytes ?? null,
      ...(m.media.reason ? { reason: m.media.reason } : {}),
    };
  }
  return out;
}

export function* renderChatJson(h: ChatHeader, messages: Message[], extra: Record<string, unknown> = {}): Generator<string> {
  const head = {
    format: CHAT_JSON_FORMAT,
    exported_at: localIso(h.exportedAt),
    chat: { title: h.title, kind: h.kind, phone: h.phone || null },
    period: { from: h.from, to: h.to },
    incomplete: h.incomplete,
    message_count: h.total,
    ...extra,
  };
  const headText = JSON.stringify(head, null, 2); // termina em "\n}"
  yield `${headText.slice(0, -2)},\n  "messages": [\n`;
  let buffer: string[] = [];
  for (let i = 0; i < messages.length; i++) {
    buffer.push(`    ${JSON.stringify(messageJson(messages[i]))}${i < messages.length - 1 ? ',' : ''}`);
    if (buffer.length >= 500) {
      yield `${buffer.join('\n')}\n`;
      buffer = [];
    }
  }
  if (buffer.length) yield `${buffer.join('\n')}\n`;
  yield '  ]\n}\n';
}
