// PDF do lote, escrito em fluxo (sem montar o arquivo inteiro na memória). Puro: recebe
// os JPEGs de fora, testado em Node e validado com o pdf.js.
//
// Estrutura:
//   - sumário no começo (A4), com um link clicável para cada página capturada e as que
//     falharam listadas com o motivo;
//   - uma página do PDF por página capturada, com cabeçalho (título, URL clicável e data
//     da captura) e a imagem embaixo, na largura da janela de captura (1 px = 0,75 pt);
//   - marcadores (bookmarks) com o título completo de cada página.
//
// Limite: a altura de uma página PDF vai até 14.400 pt (200 polegadas; "PDF Reference",
// apêndice C, limites de implementação). Uma captura mais alta que isso vira várias
// páginas ("parte 1 de N"), todas desenhando o MESMO objeto de imagem com deslocamento,
// sem repetir os bytes.
//
// Texto: as fontes padrão (Helvetica) não são embutidas e só cobrem o alfabeto latino
// (WinAnsiEncoding); outros caracteres viram "?" no cabeçalho. Os marcadores e o título
// do documento usam UTF-16 e mostram tudo.

export const PT_PER_PX = 0.75;
export const MAX_PAGE_PT = 14400;
const A4 = { w: 595.28, h: 841.89 };

export interface PdfPartPlan {
  /** Tamanho do JPEG, em pixels. */
  w: number;
  h: number;
}

export interface PdfItemPlan {
  n: number;
  title: string;
  url: string;
  /** Data e hora da captura, já formatadas. */
  date: string;
  ok: boolean;
  /** Para as que falharam: o texto do motivo, já formatado. */
  failText?: string;
  /** Largura da janela de captura, em px de CSS. */
  cssWidth: number;
  parts: PdfPartPlan[];
}

export interface PdfLabels {
  toc: string;
  /** Linha abaixo do título do sumário (site, quantidades, data). */
  subtitle: string;
  captured(date: string): string;
  part(i: number, n: number): string;
  page(p: number): string;
  /** "Sumário (continuação)" etc. */
  tocMore: string;
}

export interface PdfDoc {
  title: string;
  lang: string;
  producer: string;
  creationDate: Date;
  items: PdfItemPlan[];
  labels: PdfLabels;
  /** Identificador do arquivo (16 bytes em hexadecimal); aleatório se faltar. */
  id?: string;
}

export type PdfSink = (chunk: Uint8Array) => void | Promise<void>;

// ---------------------------------------------------------------- texto (WinAnsi)

const WIN_EXTRA: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87,
  0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91,
  0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98,
  0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
};

function winCode(cp: number): number {
  if (cp >= 0x20 && cp <= 0x7e) return cp;
  if (cp >= 0xa0 && cp <= 0xff) return cp;
  return WIN_EXTRA[cp] ?? -1;
}

/** Texto → bytes WinAnsi. Quebras e controles viram espaço; o que não existe vira a letra sem acento ou "?". */
export function winAnsi(text: string): Uint8Array {
  const out: number[] = [];
  for (const ch of String(text ?? '')) {
    const cp = ch.codePointAt(0)!;
    if (cp < 0x20 || (cp >= 0x7f && cp < 0xa0)) {
      out.push(0x20);
      continue;
    }
    let c = winCode(cp);
    if (c < 0) {
      const base = ch.normalize('NFD').codePointAt(0)!;
      c = base !== cp ? winCode(base) : -1;
    }
    out.push(c < 0 ? 0x3f : c);
  }
  return Uint8Array.from(out);
}

// Larguras da Helvetica e da Helvetica-Bold (métricas AFM padrão, em 1/1000 do corpo),
// códigos 32 a 126.
// prettier-ignore
const HELV = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
// prettier-ignore
const HELV_B = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];

/** Larguras de alguns símbolos acima de 127 (o resto usa a letra sem acento, ou 556). */
const WIDE: Record<number, number> = { 0x85: 1000, 0x89: 1000, 0x8c: 1000, 0x97: 1000, 0x99: 1000, 0xc6: 1000, 0x9c: 944, 0xe6: 889, 0xa9: 737, 0xae: 737, 0x95: 350, 0xb0: 400, 0x91: 222, 0x92: 222, 0x82: 222, 0x93: 333, 0x94: 333, 0x84: 333 };

function charWidth(code: number, bold: boolean): number {
  if (code >= 32 && code <= 126) return (bold ? HELV_B : HELV)[code - 32];
  if (WIDE[code]) return WIDE[code];
  if (code >= 0xc0) {
    const base = String.fromCharCode(code).normalize('NFD').charCodeAt(0);
    if (base >= 32 && base <= 126) return Math.max((bold ? HELV_B : HELV)[base - 32], base === 0x69 ? 278 : 0);
  }
  return 556;
}

export function textWidth(bytes: Uint8Array, bold: boolean, size: number): number {
  let w = 0;
  for (const b of bytes) w += charWidth(b, bold);
  return (w * size) / 1000;
}

/** Corta o texto (com "…") para caber na largura. */
export function fitText(text: string, bold: boolean, size: number, max: number): Uint8Array {
  const b = winAnsi(text.replace(/\s+/g, ' ').trim());
  if (textWidth(b, bold, size) <= max) return b;
  const ell = (charWidth(0x85, bold) * size) / 1000;
  let w = 0;
  let i = 0;
  for (; i < b.length; i++) {
    const cw = (charWidth(b[i], bold) * size) / 1000;
    if (w + cw + ell > max) break;
    w += cw;
  }
  let end = i;
  while (end > 0 && b[end - 1] === 0x20) end--;
  const out = new Uint8Array(end + 1);
  out.set(b.subarray(0, end));
  out[end] = 0x85;
  return out;
}

// ---------------------------------------------------------------- utilidades

const num = (n: number): string => {
  const r = Math.round(n * 100) / 100;
  return Number.isInteger(r) ? String(r) : r.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
};

/** String literal do PDF a partir de bytes: ( ... ) com \ ( ) escapados. */
function literal(bytes: Uint8Array): Uint8Array {
  const out: number[] = [0x28];
  for (const b of bytes) {
    if (b === 0x5c || b === 0x28 || b === 0x29) out.push(0x5c);
    out.push(b);
  }
  out.push(0x29);
  return Uint8Array.from(out);
}

/** Texto Unicode para o PDF (marcadores, título): UTF-16BE com BOM, em hexadecimal. */
export function utf16Hex(s: string): string {
  let hex = 'FEFF';
  for (let i = 0; i < s.length; i++) hex += s.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0');
  return `<${hex}>`;
}

/** Só ASCII imprimível e sem \ ( ): para /URI. */
function asciiLiteral(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    if (c < 0x21 || c > 0x7e) out += encodeURIComponent(ch);
    else if (ch === '\\' || ch === '(' || ch === ')') out += `\\${ch}`;
    else out += ch;
  }
  return `(${out})`;
}

function pdfDate(d: Date): string {
  const p = (n: number) => String(Math.abs(n)).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  return `(D:${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}${sign}${p(Math.trunc(off / 60))}'${p(off % 60)}')`;
}

class Bytes {
  private buf = new Uint8Array(2048);
  private len = 0;
  private grow(n: number) {
    if (this.len + n <= this.buf.length) return;
    const next = new Uint8Array(Math.max(this.buf.length * 2, this.len + n));
    next.set(this.buf.subarray(0, this.len));
    this.buf = next;
  }
  ascii(s: string): this {
    this.grow(s.length);
    for (let i = 0; i < s.length; i++) this.buf[this.len++] = s.charCodeAt(i) & 0xff;
    return this;
  }
  bytes(b: Uint8Array): this {
    this.grow(b.length);
    this.buf.set(b, this.len);
    this.len += b.length;
    return this;
  }
  result(): Uint8Array {
    return this.buf.slice(0, this.len);
  }
}

/** Dimensões e cores de um JPEG (marcador SOF). null se não for JPEG. */
export function jpegInfo(b: Uint8Array): { w: number; h: number; comps: number; adobe: boolean } | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  let adobe = false;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) {
      i++;
      continue;
    }
    const m = b[i + 1];
    if (m === 0xff) {
      i++;
      continue;
    }
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
      i += 2;
      continue;
    }
    const len = (b[i + 2] << 8) | b[i + 3];
    if (m === 0xee && len >= 12 && String.fromCharCode(...b.subarray(i + 4, i + 9)) === 'Adobe') adobe = true;
    // SOF0..SOF15, menos DHT (C4), JPG (C8) e DAC (CC)
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      if (i + 9 >= b.length) return null;
      const h = (b[i + 5] << 8) | b[i + 6];
      const w = (b[i + 7] << 8) | b[i + 8];
      return { w, h, comps: b[i + 9], adobe };
    }
    i += 2 + len;
  }
  return null;
}

// ---------------------------------------------------------------- diagramação

export interface PdfSlice {
  item: number;
  part: number;
  /** Índice desta página entre as do item (0 = primeira) e total de páginas do item. */
  index: number;
  count: number;
  pageW: number;
  pageH: number;
  header: number;
  fontScale: number;
  /** Altura da imagem inteira da parte, em pt, e quanto dela fica acima desta página. */
  imgH: number;
  imgTop: number;
  sliceH: number;
  pageNo: number;
  obj: { page: number; content: number; link: number };
}

export interface PdfTocEntry {
  item: number;
  y: number;
  annot: number;
}

export interface PdfLayout {
  objCount: number;
  toc: Array<{ obj: { page: number; content: number }; entries: PdfTocEntry[] }>;
  /** Objeto de imagem de cada parte de cada item (0 para as que falharam). */
  images: number[][];
  slices: PdfSlice[];
  /** Primeira página (fatia) de cada item que deu certo. */
  firstSlice: Map<number, PdfSlice>;
  outlines: Array<{ obj: number; item: number | -1 }>;
  pageCount: number;
}

const TOC = { top: 72, entryH: 30, bottom: 50, left: 50, right: 50 };
export const TOC_PER_PAGE = Math.floor((A4.h - TOC.top - 70 - TOC.bottom) / TOC.entryH);

const OBJ = { catalog: 1, pages: 2, outlines: 3, font: 4, fontBold: 5, info: 6 };

export function layoutPdf(doc: PdfDoc): PdfLayout {
  let next = 7;
  const alloc = () => next++;
  const tocCount = Math.max(1, Math.ceil(doc.items.length / TOC_PER_PAGE));
  const toc: PdfLayout['toc'] = [];
  for (let t = 0; t < tocCount; t++) {
    const page = { obj: { page: alloc(), content: alloc() }, entries: [] as PdfTocEntry[] };
    const first = t * TOC_PER_PAGE;
    for (let k = 0; k < TOC_PER_PAGE && first + k < doc.items.length; k++) {
      const item = first + k;
      const y = A4.h - TOC.top - 70 - k * TOC.entryH;
      page.entries.push({ item, y, annot: doc.items[item].ok ? alloc() : 0 });
    }
    toc.push(page);
  }
  const images: number[][] = [];
  const slices: PdfSlice[] = [];
  const firstSlice = new Map<number, PdfSlice>();
  let pageNo = tocCount;
  doc.items.forEach((it, item) => {
    if (!it.ok || !it.parts.length) {
      images.push([]);
      return;
    }
    const pageW = Math.max(72, it.cssWidth * PT_PER_PX);
    const fontScale = Math.min(1.6, Math.max(0.75, pageW / 600));
    const header = Math.round(46 * fontScale);
    const maxSlice = MAX_PAGE_PT - header;
    const imgs: number[] = [];
    const itemSlices: Array<Omit<PdfSlice, 'index' | 'count' | 'pageNo' | 'obj'>> = [];
    it.parts.forEach((p, part) => {
      imgs.push(alloc());
      const imgH = (p.h * pageW) / Math.max(1, p.w);
      const n = Math.max(1, Math.ceil(imgH / maxSlice));
      const sliceH = imgH / n;
      for (let k = 0; k < n; k++) itemSlices.push({ item, part, pageW, pageH: header + sliceH, header, fontScale, imgH, imgTop: k * sliceH, sliceH });
    });
    images.push(imgs);
    itemSlices.forEach((s, index) => {
      const full: PdfSlice = { ...s, index, count: itemSlices.length, pageNo: ++pageNo, obj: { page: alloc(), content: alloc(), link: alloc() } };
      slices.push(full);
      if (index === 0) firstSlice.set(item, full);
    });
  });
  const outlines: PdfLayout['outlines'] = [{ obj: alloc(), item: -1 }];
  doc.items.forEach((it, item) => {
    if (firstSlice.has(item)) outlines.push({ obj: alloc(), item });
  });
  return { objCount: next - 1, toc, images, slices, firstSlice, outlines, pageCount: pageNo };
}

// ---------------------------------------------------------------- escrita

const C = {
  ink: '0.07 0.08 0.1',
  muted: '0.4 0.42 0.47',
  link: '0.1 0.33 0.78',
  band: '0.957 0.961 0.969',
  rule: '0.82 0.83 0.86',
};

function textOp(out: Bytes, font: 'F1' | 'F2', size: number, x: number, y: number, color: string, bytes: Uint8Array) {
  out.ascii(`BT /${font} ${num(size)} Tf ${color} rg ${num(x)} ${num(y)} Td `).bytes(literal(bytes)).ascii(' Tj ET\n');
}

function itemTitle(it: PdfItemPlan): string {
  return it.title.trim() || it.url;
}

export async function writePdf(doc: PdfDoc, getJpeg: (item: number, part: number) => Promise<Uint8Array>, sink: PdfSink): Promise<number> {
  const L = layoutPdf(doc);
  const enc = new TextEncoder();
  const offsets = new Array<number>(L.objCount + 1).fill(0);
  let offset = 0;
  const write = async (b: Uint8Array | string) => {
    const u = typeof b === 'string' ? enc.encode(b) : b;
    offset += u.length;
    await sink(u);
  };
  const obj = async (n: number, body: string, stream?: Uint8Array) => {
    offsets[n] = offset;
    if (stream) {
      await write(`${n} 0 obj\n${body}\nstream\n`);
      await write(stream);
      await write('\nendstream\nendobj\n');
    } else {
      await write(`${n} 0 obj\n${body}\nendobj\n`);
    }
  };
  const ref = (n: number) => `${n} 0 R`;
  const dest = (s: PdfSlice) => `[${ref(s.obj.page)} /XYZ 0 ${num(s.pageH)} null]`;

  await write(Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  await obj(OBJ.font, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  await obj(OBJ.fontBold, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  await obj(OBJ.info, `<< /Title ${utf16Hex(doc.title)} /Producer ${utf16Hex(doc.producer)} /Creator ${utf16Hex(doc.producer)} /CreationDate ${pdfDate(doc.creationDate)} >>`);

  // sumário
  const fonts = `/Font << /F1 ${ref(OBJ.font)} /F2 ${ref(OBJ.fontBold)} >>`;
  const innerW = A4.w - TOC.left - TOC.right;
  for (let t = 0; t < L.toc.length; t++) {
    const page = L.toc[t];
    const c = new Bytes();
    const titleY = A4.h - TOC.top;
    textOp(c, 'F2', 20, TOC.left, titleY, C.ink, fitText(t === 0 ? doc.labels.toc : doc.labels.tocMore, true, 20, innerW));
    textOp(c, 'F1', 9.5, TOC.left, titleY - 20, C.muted, fitText(doc.labels.subtitle, false, 9.5, innerW));
    c.ascii(`${C.rule} RG 0.6 w ${num(TOC.left)} ${num(titleY - 34)} m ${num(A4.w - TOC.right)} ${num(titleY - 34)} l S\n`);
    for (const e of page.entries) {
      const it = doc.items[e.item];
      const nText = winAnsi(String(it.n).padStart(2, '0'));
      textOp(c, 'F2', 10, TOC.left, e.y, it.ok ? C.muted : C.rule, nText);
      const right = it.ok ? doc.labels.page(L.firstSlice.get(e.item)!.pageNo) : '';
      const rightB = winAnsi(right);
      const rightW = textWidth(rightB, false, 10);
      const textX = TOC.left + 30;
      const avail = A4.w - TOC.right - textX - (rightW ? rightW + 12 : 0);
      textOp(c, it.ok ? 'F2' : 'F1', 10.5, textX, e.y, it.ok ? C.ink : C.muted, fitText(itemTitle(it), it.ok, 10.5, avail));
      if (rightW) textOp(c, 'F1', 10, A4.w - TOC.right - rightW, e.y, C.muted, rightB);
      const sub = it.ok ? it.url : `${it.failText || ''} · ${it.url}`;
      textOp(c, 'F1', 7.5, textX, e.y - 11, C.muted, fitText(sub, false, 7.5, A4.w - TOC.right - textX));
    }
    const annots = page.entries.filter((e) => e.annot).map((e) => ref(e.annot));
    await obj(page.obj.content, `<< /Length ${c.result().length} >>`, c.result());
    for (const e of page.entries) {
      if (!e.annot) continue;
      const s = L.firstSlice.get(e.item)!;
      const rect = [TOC.left - 4, e.y - 15, A4.w - TOC.right + 4, e.y + 12].map(num).join(' ');
      await obj(e.annot, `<< /Type /Annot /Subtype /Link /Rect [${rect}] /Border [0 0 0] /Dest ${dest(s)} >>`);
    }
    await obj(
      page.obj.page,
      `<< /Type /Page /Parent ${ref(OBJ.pages)} /MediaBox [0 0 ${num(A4.w)} ${num(A4.h)}] /Resources << ${fonts} >> /Contents ${ref(page.obj.content)}${annots.length ? ` /Annots [${annots.join(' ')}]` : ''} >>`,
    );
  }

  // páginas capturadas
  for (let item = 0; item < doc.items.length; item++) {
    const it = doc.items[item];
    const imgs = L.images[item];
    if (!imgs.length) continue;
    const itemSlices = L.slices.filter((s) => s.item === item);
    for (let part = 0; part < imgs.length; part++) {
      const jpeg = await getJpeg(item, part);
      const info = jpegInfo(jpeg);
      if (!info) throw new Error(`pdf-jpeg-invalido:${item}:${part}`);
      const cs = info.comps === 1 ? '/DeviceGray' : info.comps === 4 ? '/DeviceCMYK' : '/DeviceRGB';
      const decode = info.comps === 4 && info.adobe ? ' /Decode [1 0 1 0 1 0 1 0]' : '';
      await obj(imgs[part], `<< /Type /XObject /Subtype /Image /Width ${info.w} /Height ${info.h} /ColorSpace ${cs} /BitsPerComponent 8 /Filter /DCTDecode${decode} /Length ${jpeg.length} >>`, jpeg);
      for (const s of itemSlices.filter((x) => x.part === part)) {
        const c = new Bytes();
        const pad = 12 * s.fontScale;
        const textW = s.pageW - 2 * pad;
        // imagem: recorta a área abaixo do cabeçalho e desloca para mostrar o trecho certo
        const imgY = s.sliceH + s.imgTop - s.imgH;
        c.ascii(`q 0 0 ${num(s.pageW)} ${num(s.sliceH)} re W n ${num(s.pageW)} 0 0 ${num(s.imgH)} 0 ${num(imgY)} cm /Im0 Do Q\n`);
        // cabeçalho
        c.ascii(`${C.band} rg 0 ${num(s.sliceH)} ${num(s.pageW)} ${num(s.header)} re f\n`);
        c.ascii(`${C.rule} RG ${num(0.6 * s.fontScale)} w 0 ${num(s.sliceH)} m ${num(s.pageW)} ${num(s.sliceH)} l S\n`);
        const fsTitle = 10 * s.fontScale;
        const fsSmall = 7.5 * s.fontScale;
        const top = s.pageH;
        textOp(c, 'F2', fsTitle, pad, top - 15 * s.fontScale, C.ink, fitText(itemTitle(it), true, fsTitle, textW));
        const urlBytes = fitText(it.url, false, fsSmall, textW);
        const urlY = top - 27 * s.fontScale;
        textOp(c, 'F1', fsSmall, pad, urlY, C.link, urlBytes);
        const meta = doc.labels.captured(it.date) + (s.count > 1 ? ` · ${doc.labels.part(s.index + 1, s.count)}` : '');
        textOp(c, 'F1', fsSmall, pad, top - 38 * s.fontScale, C.muted, fitText(meta, false, fsSmall, textW));
        const content = c.result();
        await obj(s.obj.content, `<< /Length ${content.length} >>`, content);
        const urlW = textWidth(urlBytes, false, fsSmall);
        const linkRect = [pad - 2, urlY - 2.5 * s.fontScale, pad + urlW + 2, urlY + fsSmall].map(num).join(' ');
        await obj(s.obj.link, `<< /Type /Annot /Subtype /Link /Rect [${linkRect}] /Border [0 0 0] /A << /S /URI /URI ${asciiLiteral(it.url)} >> >>`);
        await obj(
          s.obj.page,
          `<< /Type /Page /Parent ${ref(OBJ.pages)} /MediaBox [0 0 ${num(s.pageW)} ${num(s.pageH)}] /Resources << ${fonts} /XObject << /Im0 ${ref(imgs[part])} >> >> /Contents ${ref(s.obj.content)} /Annots [${ref(s.obj.link)}] >>`,
        );
      }
    }
  }

  // árvore de páginas, marcadores, catálogo
  const kids = [...L.toc.map((t) => ref(t.obj.page)), ...L.slices.map((s) => ref(s.obj.page))];
  await obj(OBJ.pages, `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`);
  const ol = L.outlines;
  for (let k = 0; k < ol.length; k++) {
    const o = ol[k];
    const title = o.item < 0 ? doc.labels.toc : `${String(doc.items[o.item].n).padStart(2, '0')}. ${itemTitle(doc.items[o.item])}`;
    const d = o.item < 0 ? `[${ref(L.toc[0].obj.page)} /XYZ 0 ${num(A4.h)} null]` : dest(L.firstSlice.get(o.item)!);
    const links = `${k > 0 ? ` /Prev ${ref(ol[k - 1].obj)}` : ''}${k < ol.length - 1 ? ` /Next ${ref(ol[k + 1].obj)}` : ''}`;
    await obj(o.obj, `<< /Title ${utf16Hex(title.slice(0, 300))} /Parent ${ref(OBJ.outlines)}${links} /Dest ${d} >>`);
  }
  await obj(OBJ.outlines, `<< /Type /Outlines /First ${ref(ol[0].obj)} /Last ${ref(ol[ol.length - 1].obj)} /Count ${ol.length} >>`);
  await obj(
    OBJ.catalog,
    `<< /Type /Catalog /Pages ${ref(OBJ.pages)} /Outlines ${ref(OBJ.outlines)} /PageMode /UseOutlines /PageLayout /OneColumn /Lang ${asciiLiteral(doc.lang)} /ViewerPreferences << /DisplayDocTitle true >> >>`,
  );

  const xrefAt = offset;
  let xref = `xref\n0 ${L.objCount + 1}\n0000000000 65535 f \n`;
  for (let n = 1; n <= L.objCount; n++) {
    if (!offsets[n]) throw new Error(`pdf-objeto-faltando:${n}`);
    xref += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  }
  const id = doc.id || randomHex(16);
  await write(`${xref}trailer\n<< /Size ${L.objCount + 1} /Root ${ref(OBJ.catalog)} /Info ${ref(OBJ.info)} /ID [<${id}> <${id}>] >>\nstartxref\n${xrefAt}\n%%EOF\n`);
  return offset;
}

function randomHex(n: number): string {
  const b = new Uint8Array(n);
  globalThis.crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}
