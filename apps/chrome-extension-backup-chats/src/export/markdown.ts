// conversa.md: a conversa em Markdown, para ler em qualquer editor de texto, guardar
// em notas (Obsidian, Notion) ou entregar a uma IA. Uma seção por dia; cada mensagem
// com a hora e quem mandou; mídias como links para a pasta ao lado.
//
// Fidelidade: o texto das mensagens sai como foi escrito. Os caracteres que o Markdown
// leria como formatação (* _ ` ~ [ ] < \ e marcas no começo da linha) são escapados
// com barra invertida, então um visualizador mostra o texto original, sem negrito,
// links ou títulos que ninguém escreveu.

import type { Locale } from '../shared/types';
import { formatDate, formatDateTime, formatTime, type Labels, mediaStatusText } from './labels';
import { kindLabel, periodText, relPath, type ChatHeader } from './html';
import type { Message } from './timeline';

/** Quebra de linha dentro do mesmo parágrafo (dois espaços no fim da linha, CommonMark). */
const BR = '  \n';

/**
 * Texto literal em Markdown: escapa o que viraria formatação e o que, no começo da
 * linha, viraria título, citação, lista ou régua. Espaços no começo da linha viram
 * espaços não separáveis, para não virar bloco de código.
 */
export function mdText(text: string): string {
  return String(text ?? '')
    .split(/\r?\n/)
    .map((line) => {
      let l = line.replace(/[\\`*_~[\]<]/g, (c) => `\\${c}`).replace(/&(?=#?\w+;)/g, '\\&');
      l = l.replace(/^[ \t]+/, (ws) => ' '.repeat(ws.replace(/\t/g, '    ').length));
      l = l.replace(/^( *)([#>+=|-])/, '$1\\$2');
      l = l.replace(/^( *\d+)([.)])(?=\s|$)/, '$1\\$2');
      return l;
    })
    .join(BR);
}

function mediaLine(m: Message, L: Labels): string {
  const media = m.media;
  if (!media) return '';
  const what = L.types[m.type] || L.types.unknown;
  if (media.status === 'saved' && media.file) {
    const href = relPath(media.file);
    if (m.type === 'image' || m.type === 'sticker' || (m.type === 'gif' && !(media.mime || '').startsWith('video/'))) {
      return `![${mdText(what)}](${href})`;
    }
    const name = m.type === 'document' && media.name ? media.name : what;
    return `[${mdText(name)}](${href})`;
  }
  const name = media.name ? ` "${media.name}"` : '';
  return `*${mdText(`${what}${name}: ${mediaStatusText(L, media)}`)}*`;
}

/** Gera o Markdown em pedaços, para conversas grandes não virarem uma string gigante. */
export function* renderChatMd(h: ChatHeader, messages: Message[], L: Labels, locale: Locale): Generator<string> {
  const sub = [kindLabel(h.kind, L), h.phone ? `+${h.phone}` : ''].filter(Boolean).join(' · ');
  const head = [
    `# ${mdText(h.title)}`,
    '',
    `${mdText(sub)}${BR}${mdText(`${L.exportedAt} ${formatDateTime(h.exportedAt, locale)} · ${L.period}: ${periodText(h, L, locale)} · ${h.total} ${L.messagesCount}`)}`,
    '',
  ];
  if (h.incomplete) head.push(`> **${mdText(L.incomplete)}**`, '');
  yield `${head.join('\n')}\n`;

  let lastDay = '';
  let buffer: string[] = [];
  for (const m of messages) {
    const day = m.date ? formatDate(m.date, locale) : '';
    if (day && day !== lastDay) {
      buffer.push(`## ${mdText(day)}`, '');
      lastDay = day;
    }
    if (m.kind === 'system') {
      buffer.push(`*${mdText(m.text)}*`, '');
    } else {
      const time = m.date ? formatTime(m.date, locale) : m.timeText || L.undated;
      const who = m.fromMe ? L.you : m.author || (h.kind === 'group' ? L.unknownAuthor : h.title);
      const flags = [m.forwarded ? L.forwarded : '', m.edited ? L.edited : ''].filter(Boolean);
      const header = `**${mdText(`${time} · ${who}`)}**${flags.length ? ` *(${mdText(flags.join(', '))})*` : ''}`;
      const body: string[] = [];
      if (m.type === 'deleted') body.push(`*${mdText(L.deleted)}*`);
      else {
        const media = mediaLine(m, L);
        if (media) body.push(media);
        if (m.text) body.push(mdText(m.text));
      }
      if (m.quoted) {
        // a mensagem respondida entre o cabeçalho e o texto, como no balão do WhatsApp
        const quote = mdText(m.quoted).split(BR).map((l) => `> ${l}`).join(BR);
        buffer.push(header, '', `> *${mdText(L.quoted)}*${BR}${quote}`, '');
        if (body.length) buffer.push(body.join(BR), '');
      } else {
        buffer.push([header, ...body].join(BR), '');
      }
    }
    if (buffer.length >= 400) {
      yield `${buffer.join('\n')}\n`;
      buffer = [];
    }
  }
  if (buffer.length) yield `${buffer.join('\n')}\n`;
  yield `---\n\n*${mdText(`${L.appName} · ${L.disclaimer}`)}*\n`;
}
