// index.csv do ZIP: uma linha por página do lote. Puro, testado em Node.
//
// - RFC 4180: campos com separador, aspas ou quebra de linha vão entre aspas, e as
//   aspas internas dobram; linhas terminam em CRLF.
// - Separador: ";" em português (o Excel em pt-BR usa a vírgula como decimal e abriria
//   tudo numa coluna só); "," em inglês.
// - BOM UTF-8 no começo, para o Excel reconhecer os acentos.
// - Títulos vêm das páginas (dado de terceiros): um campo que começa com = + - @ ou
//   tabulação ganha um apóstrofo na frente, para a planilha não tratar como fórmula.

export interface CsvRow {
  n: number;
  title: string;
  url: string;
  /** Data e hora já formatadas (ou vazio, se a página não foi capturada). */
  date: string;
  status: string;
  files: string[];
}

export interface CsvLabels {
  n: string;
  title: string;
  url: string;
  date: string;
  status: string;
  files: string;
}

const FORMULA = /^[=+\-@\t\r]/;

export function csvField(value: string, sep: string): string {
  let v = String(value ?? '');
  if (FORMULA.test(v)) v = `'${v}`;
  if (v.includes(sep) || v.includes('"') || v.includes('\n') || v.includes('\r')) v = `"${v.replace(/"/g, '""')}"`;
  return v;
}

export function buildCsv(rows: CsvRow[], labels: CsvLabels, sep: ';' | ','): string {
  const line = (cells: string[]) => cells.map((c) => csvField(c, sep)).join(sep);
  const out = [line([labels.n, labels.title, labels.url, labels.date, labels.status, labels.files])];
  for (const r of rows) out.push(line([String(r.n), r.title, r.url, r.date, r.status, r.files.join(' ')]));
  return `﻿${out.join('\r\n')}\r\n`;
}
