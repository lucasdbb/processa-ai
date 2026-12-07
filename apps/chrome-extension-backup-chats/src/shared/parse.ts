// Leitura de textos que o WhatsApp Web mostra: hora, data, separadores de dia,
// data-pre-plain-text e telefones. Funções puras, testadas em Node.

export interface YMD { y: number; m: number; d: number }
export interface HM { h: number; min: number }
export type DateOrder = 'dmy' | 'mdy' | 'ymd';

/** Partes de data-pre-plain-text: "[14:05, 07/12/2026] Ana Souza: ". */
export interface PrePlain { time: string; date: string; author: string }

const PRE_RE = /^\s*\[([^,\]]+),\s*([^\]]+)\]\s*([\s\S]*?):\s*$/;

export function splitPrePlain(value: string): PrePlain | null {
  const m = PRE_RE.exec(String(value || ''));
  if (!m) return null;
  return { time: m[1].trim(), date: m[2].trim(), author: m[3].trim() };
}

const TIME_RE = /^\s*(\d{1,2})[:.h](\d{2})(?:[:.]\d{2})?\s*([ap])?\.?\s*(?:m\.?)?\s*$/i;

/** "14:05", "2:05 PM", "2:05 p.m.", "14.05" → {h, min}. */
export function parseTime(text: string): HM | null {
  const m = TIME_RE.exec(String(text || '').replace(/ | /g, ' '));
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  const ap = (m[3] || '').toLowerCase();
  if (ap === 'p' && h < 12) h += 12;
  if (ap === 'a' && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return { h, min };
}

const NUM_DATE_RE = /^\s*(\d{1,4})[/.\-](\d{1,2})[/.\-](\d{1,4})\s*$/;

function fullYear(y: number): number {
  return y < 100 ? 2000 + y : y;
}

function valid(y: number, m: number, d: number): YMD | null {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2009 || y > 2100) return null;
  const probe = new Date(y, m - 1, d);
  if (probe.getMonth() !== m - 1 || probe.getDate() !== d) return null;
  return { y, m, d };
}

/** "07/12/2026" (dmy), "12/7/2026" (mdy), "2026-12-07" (ymd). */
export function parseNumericDate(text: string, order: DateOrder): YMD | null {
  const m = NUM_DATE_RE.exec(String(text || ''));
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  const c = Number(m[3]);
  if (m[1].length === 4) return valid(a, b, c);
  if (order === 'mdy') return valid(fullYear(c), a, b);
  return valid(fullYear(c), b, a);
}

/**
 * Descobre se as datas numéricas vêm como dia/mês ou mês/dia. Uma data com o
 * primeiro número maior que 12 decide; sem isso, vale o idioma da página.
 */
export function inferDateOrder(samples: string[], langHint: string): DateOrder {
  let dmy = 0;
  let mdy = 0;
  for (const s of samples) {
    const m = NUM_DATE_RE.exec(s);
    if (!m || m[1].length === 4) continue;
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a > 12 && b <= 12) dmy++;
    else if (b > 12 && a <= 12) mdy++;
  }
  if (dmy !== mdy) return dmy > mdy ? 'dmy' : 'mdy';
  return /^en-(us|ph)\b/i.test(langHint || '') || /^en$/i.test(langHint || '') ? 'mdy' : 'dmy';
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

const TODAY = ['hoje', 'today', 'hoy'];
const YESTERDAY = ['ontem', 'yesterday', 'ayer'];
const WEEKDAYS: string[][] = [
  ['domingo', 'sunday'],
  ['segunda-feira', 'segunda', 'monday', 'lunes'],
  ['terca-feira', 'terca', 'tuesday', 'martes'],
  ['quarta-feira', 'quarta', 'wednesday', 'miercoles'],
  ['quinta-feira', 'quinta', 'thursday', 'jueves'],
  ['sexta-feira', 'sexta', 'friday', 'viernes'],
  ['sabado', 'saturday', 'sabado'],
];
const MONTHS: string[][] = [
  ['janeiro', 'january', 'jan'], ['fevereiro', 'february', 'fev', 'feb'], ['marco', 'march', 'mar'],
  ['abril', 'april', 'abr', 'apr'], ['maio', 'may', 'mai'], ['junho', 'june', 'jun'],
  ['julho', 'july', 'jul'], ['agosto', 'august', 'ago', 'aug'], ['setembro', 'september', 'set', 'sep'],
  ['outubro', 'october', 'out', 'oct'], ['novembro', 'november', 'nov'], ['dezembro', 'december', 'dez', 'dec'],
];

function monthIndex(word: string): number {
  const w = fold(word).replace(/\.$/, '');
  return MONTHS.findIndex((names) => names.includes(w));
}

function ymdOf(date: Date): YMD {
  return { y: date.getFullYear(), m: date.getMonth() + 1, d: date.getDate() };
}

/**
 * Texto do separador de dia da conversa → data. Aceita "Hoje", "Ontem", dia da
 * semana (últimos 7 dias), datas numéricas e por extenso ("7 de dezembro de 2026",
 * "December 7, 2026"). Desconhecido → null.
 */
export function parseDivider(text: string, now: Date, order: DateOrder): YMD | null {
  const t = fold(String(text || '').replace(/ | /g, ' '));
  if (!t) return null;
  if (TODAY.includes(t)) return ymdOf(now);
  if (YESTERDAY.includes(t)) return ymdOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const wd = WEEKDAYS.findIndex((names) => names.includes(t));
  if (wd >= 0) {
    for (let back = 2; back <= 7; back++) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
      if (day.getDay() === wd) return ymdOf(day);
    }
    return null;
  }
  const numeric = parseNumericDate(t, order);
  if (numeric) return numeric;
  // "7 de dezembro de 2026", "7 de dezembro" (ano atual)
  let m = /^(\d{1,2})\s+de\s+([a-z.]+)(?:\s+de\s+(\d{4}))?$/.exec(t);
  if (m) {
    const mi = monthIndex(m[2]);
    if (mi >= 0) return valid(m[3] ? Number(m[3]) : now.getFullYear(), mi + 1, Number(m[1]));
  }
  // "december 7, 2026", "december 7"
  m = /^([a-z.]+)\s+(\d{1,2})(?:,\s*(\d{4}))?$/.exec(t);
  if (m) {
    const mi = monthIndex(m[1]);
    if (mi >= 0) return valid(m[3] ? Number(m[3]) : now.getFullYear(), mi + 1, Number(m[2]));
  }
  // "7 december 2026"
  m = /^(\d{1,2})\s+([a-z.]+)\s+(\d{4})$/.exec(t);
  if (m) {
    const mi = monthIndex(m[2]);
    if (mi >= 0) return valid(Number(m[3]), mi + 1, Number(m[1]));
  }
  return null;
}

/** Só os separadores relativos ("Hoje", "Ontem", dia da semana), que dependem de quando foram lidos. */
export function parseRelativeDivider(text: string, now: Date): YMD | null {
  const t = fold(String(text || '').replace(/\u202f|\u00a0/g, ' '));
  if (!TODAY.includes(t) && !YESTERDAY.includes(t) && !WEEKDAYS.some((names) => names.includes(t))) return null;
  return parseDivider(text, now, 'dmy');
}

/** O texto parece um separador de dia? (para distinguir de avisos do sistema) */
export function looksLikeDivider(text: string, now: Date): boolean {
  return parseDivider(text, now, 'dmy') !== null || parseDivider(text, now, 'mdy') !== null;
}

// ─── Telefones ───

const PHONE_RE = /^\+?\s*\d[\d\s().\-]{6,}\d$/;

/** "+55 11 98765-4321" é um telefone; "Ana" não. */
export function looksLikePhone(text: string): boolean {
  const t = String(text || '').replace(/‪|‬|‎|‏/g, '').trim();
  if (!PHONE_RE.test(t)) return false;
  const digits = t.replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15;
}

/** Só os dígitos de um telefone exibido; '' se não for telefone. Não inventa código de país. */
export function normalizePhone(text: string): string {
  return looksLikePhone(text) ? String(text).replace(/\D/g, '') : '';
}

/** Telefone em formato internacional para VCF e planilhas: "+5511987654321". */
export function e164(digits: string): string {
  return digits ? `+${digits}` : '';
}

// ─── Datas de saída ───

const pad = (n: number, size = 2) => String(n).padStart(size, '0');

/** Data local com fuso, ex.: "2026-12-07T14:05:00-03:00". */
export function localIso(date: Date): string {
  const off = -date.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const abs = Math.abs(off);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

export function ymdKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** "AAAA-MM-DD" do formulário → início do dia local. */
export function startOfDay(ymd: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || '');
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

/** "AAAA-MM-DD" do formulário → último milissegundo do dia local. */
export function endOfDay(ymd: string): Date | null {
  const start = startOfDay(ymd);
  return start ? new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1, 0, 0, 0, -1) : null;
}
