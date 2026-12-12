// Planilhas (XLSX com SheetJS), CSV e vCard 3.0.

import * as XLSX from 'xlsx';
import { e164, localIso } from '../shared/parse';
import type { Locale } from '../shared/types';
import { sourceKindOf, type Contact } from './contacts';
import { formatDate, formatTime, type Labels, mediaStatusText } from './labels';
import type { Message } from './timeline';

export const XLSX_CELL_LIMIT = 32767;

function cellText(text: string, L: Labels): string {
  const s = String(text ?? '');
  if (s.length <= XLSX_CELL_LIMIT) return s;
  const note = ` ${L.truncated}`;
  return s.slice(0, XLSX_CELL_LIMIT - note.length) + note;
}

function sheetFromRows(rows: (string | number)[][], widths: number[]): XLSX.WorkSheet {
  // Todas as células de texto ficam como texto (tipo "s"): nada vira fórmula.
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = widths.map((wch) => ({ wch }));
  if (rows.length > 1) ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length - 1, c: rows[0].length - 1 } }) };
  return ws;
}

function workbookBytes(ws: XLSX.WorkSheet, sheetName: string): Uint8Array {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true }) as ArrayBuffer;
  return new Uint8Array(out);
}

export function chatXlsx(messages: Message[], L: Labels, locale: Locale): Uint8Array {
  const rows: (string | number)[][] = [[
    L.colDate, L.colTime, L.colIso, L.colAuthor, L.colFromMe, L.colType, L.colText, L.colQuoted, L.colMediaFile, L.colMediaStatus,
  ]];
  for (const m of messages) {
    rows.push([
      m.date ? formatDate(m.date, locale) : '',
      m.date ? formatTime(m.date, locale) : m.timeText,
      m.date ? localIso(m.date) : '',
      m.fromMe ? L.you : m.author,
      m.fromMe ? L.yes : L.no,
      L.types[m.type] || L.types.unknown,
      cellText(m.type === 'deleted' ? L.deleted : m.text, L),
      cellText(m.quoted, L),
      m.media && m.media.status === 'saved' ? m.media.file || '' : '',
      m.media ? mediaStatusText(L, m.media) : '',
    ]);
  }
  return workbookBytes(sheetFromRows(rows, [11, 7, 25, 22, 9, 14, 70, 30, 30, 26]), L.sheetMessages);
}

function roleText(role: string, L: Labels): string {
  return role === 'admin' ? L.roleAdmin : role === 'member' ? L.roleMember : '';
}

/** Linhas planas de contatos, iguais no XLSX e no CSV. */
export function contactRows(contacts: Contact[], L: Labels): string[][] {
  const rows: string[][] = [[L.colName, L.colPhone, L.colSources, L.colSourceKind, L.colRole]];
  for (const c of contacts) {
    const kind = sourceKindOf(c);
    const roles = c.sources.filter((s) => s.kind === 'group' && s.role);
    rows.push([
      c.name,
      e164(c.phone),
      c.sources.map((s) => s.chat).join('; '),
      kind === 'both' ? L.kindBoth : kind === 'group' ? L.group.toLowerCase() : 'individual',
      roles.map((s) => `${roleText(s.role, L)} (${s.chat})`).join('; '),
    ]);
  }
  return rows;
}

export function contactsXlsx(contacts: Contact[], L: Labels): Uint8Array {
  return workbookBytes(sheetFromRows(contactRows(contacts, L), [30, 18, 50, 18, 40]), L.sheetContacts);
}

// ─── CSV (RFC 4180, UTF-8 com BOM para o Excel reconhecer os acentos) ───

const RISKY_START = /^[=+\-@\t\r]/;
const NUMERIC = /^[+-]?\d[\d\s().\-]*$/;

/**
 * Proteção contra "injeção de fórmula": uma célula que começa com = + - @ vira
 * fórmula no Excel. Nomes vêm de outras pessoas, então ganham um apóstrofo na
 * frente. Telefones e números puros (ex.: "+5511987654321") ficam como estão.
 */
export function csvSafe(value: string): string {
  const s = String(value ?? '');
  if (RISKY_START.test(s) && !NUMERIC.test(s)) return `'${s}`;
  return s;
}

/**
 * Toda célula vai entre aspas: o Excel em português separa CSV por ";" e, sem
 * aspas, um nome como "x;=1+1" viraria duas células, a segunda uma fórmula.
 */
function csvCell(value: string): string {
  return `"${csvSafe(value).replace(/"/g, '""')}"`;
}

export function toCsv(rows: string[][]): string {
  return '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function contactsCsv(contacts: Contact[], L: Labels): string {
  return toCsv(contactRows(contacts, L));
}

export function contactsJson(contacts: Contact[], exportedAt: Date): string {
  return JSON.stringify({
    format: 'contacts-backup/1',
    exported_at: localIso(exportedAt),
    count: contacts.length,
    contacts: contacts.map((c) => ({
      name: c.name || null,
      phone: c.phone ? e164(c.phone) : null,
      source_kind: sourceKindOf(c),
      sources: c.sources.map((s) => ({ chat: s.chat, kind: s.kind, role: s.role || null })),
    })),
  }, null, 2) + '\n';
}

// ─── vCard 3.0 (RFC 2426), gerado à mão ───

export function vcardEscape(value: string): string {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

const encoder = new TextEncoder();

/** Dobra linhas com mais de 75 octetos (RFC 2425 §5.8.1) sem partir um caractere UTF-8. */
export function foldLine(line: string): string {
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = '';
  let size = 0;
  let limit = 75;
  for (const ch of line) {
    const n = encoder.encode(ch).length;
    if (size + n > limit) {
      parts.push(current);
      current = '';
      size = 0;
      limit = 74; // as linhas seguintes começam com um espaço
    }
    current += ch;
    size += n;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

export function contactsVcf(contacts: Contact[], L: Labels): { text: string; written: number; skipped: number } {
  const cards: string[] = [];
  let skipped = 0;
  for (const c of contacts) {
    if (!c.phone) {
      skipped++;
      continue;
    }
    const name = c.name || e164(c.phone);
    const note = c.sources
      .map((s) => (s.kind === 'group' && s.role ? `${s.chat} (${roleText(s.role, L)})` : s.chat))
      .join(', ');
    const lines = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      `FN:${vcardEscape(name)}`,
      `N:;${vcardEscape(name)};;;`,
      `TEL;TYPE=CELL:${e164(c.phone)}`,
      note ? `NOTE:${vcardEscape(`${L.colSources}: ${note}`)}` : '',
      'END:VCARD',
    ].filter(Boolean).map(foldLine);
    cards.push(lines.join('\r\n'));
  }
  return { text: cards.length ? cards.join('\r\n') + '\r\n' : '', written: cards.length, skipped };
}
