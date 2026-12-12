// Monta a linha do tempo de uma conversa a partir dos itens lidos da tela:
// ordena, resolve a data de cada mensagem e aplica o período escolhido.
//
// De onde vem a data:
// 0. a data exata dos dados internos do WhatsApp Web (ts), quando a mensagem veio de lá;
// 1. data-pre-plain-text da própria mensagem ("[14:05, 07/12/2026] Ana: ");
// 2. senão, o separador de dia acima dela ("Hoje", "Ontem", "07/12/2026") + a hora
//    que aparece no balão.

import type { MessageType, RawItem, RawMedia } from '../shared/types';
import {
  endOfDay, inferDateOrder, parseDivider, parseNumericDate, parseTime, splitPrePlain, startOfDay,
  type DateOrder, type YMD,
} from '../shared/parse';

export interface Message {
  key: string;
  kind: 'msg' | 'system';
  /** Data e hora local; null quando a tela não permitiu descobrir. */
  date: Date | null;
  /** Hora como exibida, quando não há data completa. */
  timeText: string;
  author: string;
  fromMe: boolean;
  type: MessageType;
  text: string;
  quoted: string;
  media?: RawMedia;
  authorPhone?: string;
  forwarded?: boolean;
  edited?: boolean;
}

export interface TimelineOptions {
  now: Date;
  /** Idioma da página do WhatsApp (document.documentElement.lang), para datas ambíguas. */
  langHint: string;
  from: string | null;
  to: string | null;
}

export interface Timeline {
  messages: Message[];
  /** Mensagens fora do período escolhido (não exportadas). */
  outOfRange: number;
  /** Mensagens sem data descoberta. */
  undated: number;
  dateOrder: DateOrder;
  first: Date | null;
  last: Date | null;
}

function at(day: YMD, h: number, min: number): Date {
  return new Date(day.y, day.m - 1, day.d, h, min);
}

/**
 * Ordem da conversa. Pela tela, a posição lida (order). Pelos dados internos, a data
 * exata manda: uma mensagem que chegou numa página "mais antiga" mas é mais nova que
 * outras já lidas fica no lugar certo. Empate na data (mesmo segundo) segue a posição;
 * item sem data fica junto do anterior.
 */
export function sortItems(items: RawItem[]): RawItem[] {
  const byOrder = [...items].sort((a, b) => a.order - b.order);
  if (!byOrder.some((i) => typeof i.ts === 'number' && i.ts > 0)) return byOrder;
  let last = -Infinity;
  return byOrder
    .map((item, idx) => {
      if (typeof item.ts === 'number' && item.ts > 0) last = item.ts;
      return { item, key: last, idx };
    })
    .sort((a, b) => a.key - b.key || a.idx - b.idx)
    .map((x) => x.item);
}

export function buildTimeline(items: RawItem[], opts: TimelineOptions): Timeline {
  const sorted = sortItems(items);
  const samples: string[] = [];
  for (const item of sorted) {
    if (item.kind === 'divider') samples.push(item.text);
    const pre = item.prePlain ? splitPrePlain(item.prePlain) : null;
    if (pre) samples.push(pre.date);
  }
  const order = inferDateOrder(samples, opts.langHint);

  const out: Message[] = [];
  let day: YMD | null = null;
  let undated = 0;
  for (const item of sorted) {
    if (item.kind === 'divider') {
      const abs = item.day ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(item.day) : null;
      day = abs ? { y: Number(abs[1]), m: Number(abs[2]), d: Number(abs[3]) } : parseDivider(item.text, opts.now, order);
      continue;
    }
    let date: Date | null = typeof item.ts === 'number' && item.ts > 0 ? new Date(item.ts) : null;
    let author = item.author;
    const pre = item.prePlain ? splitPrePlain(item.prePlain) : null;
    if (pre && !date) {
      const d = parseNumericDate(pre.date, order);
      const t = parseTime(pre.time);
      if (d && t) date = at(d, t.h, t.min);
    }
    if (pre && !author && pre.author) author = pre.author;
    if (!date && day) {
      const t = parseTime(item.time || (pre ? pre.time : ''));
      if (t) date = at(day, t.h, t.min);
    }
    if (!date && item.kind === 'msg') undated++;
    out.push({
      key: item.key,
      kind: item.kind === 'system' ? 'system' : 'msg',
      date,
      timeText: item.time || (pre ? pre.time : ''),
      author,
      fromMe: item.fromMe,
      type: item.type,
      text: item.text,
      quoted: item.quoted,
      media: item.media,
      ...(item.authorPhone ? { authorPhone: item.authorPhone } : {}),
      ...(item.forwarded ? { forwarded: true } : {}),
      ...(item.edited ? { edited: true } : {}),
    });
  }

  const from = opts.from ? startOfDay(opts.from) : null;
  const to = opts.to ? endOfDay(opts.to) : null;
  let outOfRange = 0;
  const kept = from || to
    ? out.filter((m) => {
        // Com período escolhido, mensagem sem data não tem como ser conferida: fica de fora.
        const inside = m.date !== null && (!from || m.date >= from) && (!to || m.date <= to);
        if (!inside && m.kind === 'msg') outOfRange++;
        return inside;
      })
    : out;
  const dated = kept.filter((m) => m.date);
  return {
    messages: kept,
    outOfRange,
    undated,
    dateOrder: order,
    first: dated.length ? dated[0].date : null,
    last: dated.length ? dated[dated.length - 1].date : null,
  };
}

/**
 * A data mais antiga lida até agora já passou do início do período? Usado pelo
 * leitor para parar de rolar a conversa.
 */
export function reachedBefore(items: RawItem[], from: string | null, opts: Omit<TimelineOptions, 'from' | 'to'>): boolean {
  const start = from ? startOfDay(from) : null;
  if (!start) return false;
  const tl = buildTimeline(items, { ...opts, from: null, to: null });
  return tl.first !== null && tl.first < start;
}

/**
 * Autor das mensagens recebidas sem nome. Em conversa individual é a própria conversa.
 * Em grupo, pela tela, o WhatsApp só mostra o nome na primeira mensagem de uma
 * sequência da mesma pessoa: as seguintes herdam o autor da anterior (`inherit`).
 * Pelos dados internos cada mensagem traz o próprio autor: sem nome lá, o autor é
 * desconhecido, e herdar o da anterior atribuiria a mensagem à pessoa errada.
 */
export function fillAuthors(messages: Message[], kind: 'individual' | 'group' | 'unknown', chatTitle: string, inherit = true): Message[] {
  let previous = '';
  for (const m of messages) {
    if (m.kind !== 'msg') {
      previous = '';
      continue;
    }
    if (m.fromMe) {
      previous = '';
      continue;
    }
    if (!m.author) m.author = kind === 'group' ? (inherit ? previous : '') : chatTitle;
    previous = m.author;
  }
  return messages;
}
