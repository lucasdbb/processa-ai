import { afterAll, describe, expect, it } from 'vitest';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { fitText, jpegInfo, layoutPdf, MAX_PAGE_PT, textWidth, TOC_PER_PAGE, utf16Hex, winAnsi, writePdf, type PdfDoc, type PdfItemPlan } from '../../src/export/pdf';

const dados = (f: string) => new Uint8Array(readFileSync(join(__dirname, 'dados', f)));
const RED = dados('vermelho-8x8.jpg');
const BLUE = dados('azul-16x24.jpg');
const GRAY = dados('cinza-4x4.jpg');
const O = 'https://exemplo.com.br';

const labels = {
  toc: 'Sumário',
  tocMore: 'Sumário (continuação)',
  subtitle: 'exemplo.com.br · 3 páginas · 07/12/2026 15:30',
  captured: (d: string) => `Capturada em ${d}`,
  part: (i: number, n: number) => `parte ${i} de ${n}`,
  page: (p: number) => `p. ${p}`,
};

function doc(items: PdfItemPlan[]): PdfDoc {
  return { title: 'Capturas de exemplo.com.br', lang: 'pt-BR', producer: 'Print Inteiro', creationDate: new Date(2026, 11, 7, 15, 30), items, labels, id: '00112233445566778899aabbccddeeff' };
}

async function build(d: PdfDoc, jpegs: (item: number, part: number) => Uint8Array): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  const total = await writePdf(d, async (i, p) => jpegs(i, p), (c) => void chunks.push(c));
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  expect(off).toBe(total);
  return out;
}

const tasks: Array<{ destroy(): Promise<void> }> = [];
async function open(bytes: Uint8Array) {
  const task = pdfjs.getDocument({ data: bytes.slice(), useSystemFonts: false, verbosity: 0 });
  tasks.push(task);
  return task.promise;
}
afterAll(async () => {
  for (const t of tasks) await t.destroy();
});

async function text(pdf: Awaited<ReturnType<typeof open>>, pageNo: number): Promise<string> {
  const page = await pdf.getPage(pageNo);
  const tc = await page.getTextContent();
  return tc.items.map((x) => ('str' in x ? x.str : '')).join(' ');
}

/** Segunda opinião: o pdfinfo (poppler), se houver no sistema. */
function pdfinfo(bytes: Uint8Array): string | null {
  try {
    execFileSync('pdfinfo', ['-v'], { stdio: 'ignore' });
  } catch {
    return null;
  }
  const dir = mkdtempSync(join(tmpdir(), 'pi-pdf-'));
  try {
    const f = join(dir, 't.pdf');
    writeFileSync(f, bytes);
    return execFileSync('pdfinfo', [f], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('texto do PDF', () => {
  it('WinAnsi: acentos do português ficam; o resto vira a letra base ou "?"', () => {
    expect([...winAnsi('Ação é já!')]).toEqual([0x41, 0xe7, 0xe3, 0x6f, 0x20, 0xe9, 0x20, 0x6a, 0xe1, 0x21]);
    expect([...winAnsi('“aspas” – travessão — €')]).toEqual([0x93, 0x61, 0x73, 0x70, 0x61, 0x73, 0x94, 0x20, 0x96, 0x20, 0x74, 0x72, 0x61, 0x76, 0x65, 0x73, 0x73, 0xe3, 0x6f, 0x20, 0x97, 0x20, 0x80]);
    expect(new TextDecoder('latin1').decode(winAnsi('Ő ☕ 東'))).toBe('O ? ?');
    expect([...winAnsi('a\nb\tc')]).toEqual([0x61, 0x20, 0x62, 0x20, 0x63]);
  });

  it('larguras da Helvetica e corte com reticências', () => {
    // "Hello" em Helvetica: 722+556+222+222+556 = 2278/1000 do corpo
    expect(textWidth(winAnsi('Hello'), false, 10)).toBeCloseTo(22.78, 5);
    expect(textWidth(winAnsi('Hello'), true, 10)).toBeCloseTo(7.22 + 5.56 + 2.78 + 2.78 + 6.11, 5);
    const cut = fitText('Um título bem comprido que não cabe na largura', false, 10, 100);
    expect(cut[cut.length - 1]).toBe(0x85);
    expect(textWidth(cut, false, 10)).toBeLessThanOrEqual(100);
    expect(fitText('Curto', false, 10, 100)).toEqual(winAnsi('Curto'));
  });

  it('UTF-16 para marcadores', () => {
    expect(utf16Hex('Aé☕')).toBe('<FEFF004100E92615>');
    expect(utf16Hex('😀')).toBe('<FEFFD83DDE00>');
  });

  it('lê o tamanho e as cores do JPEG', () => {
    expect(jpegInfo(RED)).toEqual({ w: 8, h: 8, comps: 3, adobe: false });
    expect(jpegInfo(BLUE)).toEqual({ w: 16, h: 24, comps: 3, adobe: false });
    expect(jpegInfo(GRAY)).toEqual({ w: 4, h: 4, comps: 1, adobe: false });
    expect(jpegInfo(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
  });
});

describe('PDF do lote', () => {
  const items: PdfItemPlan[] = [
    { n: 1, title: 'Página inicial', url: `${O}/`, date: '07/12/2026 15:30', ok: true, cssWidth: 1440, parts: [{ w: 2880, h: 4000 }] },
    { n: 2, title: 'Conta', url: `${O}/conta`, date: '', ok: false, failText: 'não capturada: pede login', cssWidth: 1440, parts: [] },
    // parte 0: 16384 px a 1x = 12288 pt (cabe); parte 1: a 0,5x = 24576 pt (vira 2 páginas)
    { n: 3, title: 'Café ☕ 東京 (loja)', url: `${O}/loja?x=(1)`, date: '07/12/2026 15:31', ok: true, cssWidth: 1440, parts: [{ w: 1440, h: 16384 }, { w: 720, h: 16384 }] },
    { n: 4, title: '', url: `${O}/celular`, date: '07/12/2026 15:32', ok: true, cssWidth: 390, parts: [{ w: 780, h: 3000 }] },
  ];

  it('diagramação: sumário, páginas, fatias e numeração', () => {
    const L = layoutPdf(doc(items));
    expect(L.toc.length).toBe(1);
    expect(L.pageCount).toBe(1 + 1 + 3 + 1);
    const s3 = L.slices.filter((s) => s.item === 2);
    expect(s3.map((s) => [s.part, s.index, s.count])).toEqual([
      [0, 0, 3],
      [1, 1, 3],
      [1, 2, 3],
    ]);
    for (const s of L.slices) expect(s.pageH).toBeLessThanOrEqual(MAX_PAGE_PT);
    expect(L.firstSlice.get(0)!.pageNo).toBe(2);
    expect(L.firstSlice.get(2)!.pageNo).toBe(3);
    expect(L.firstSlice.get(3)!.pageNo).toBe(6);
    expect(L.firstSlice.has(1)).toBe(false);
  });

  it('o pdf.js abre; sumário com links, marcadores e cabeçalhos certos', async () => {
    const bytes = await build(doc(items), (i) => (i === 3 ? BLUE : RED));
    const head = new TextDecoder('latin1').decode(bytes.subarray(0, 8));
    expect(head).toBe('%PDF-1.7');
    const pdf = await open(bytes);
    expect(pdf.numPages).toBe(6);

    const p1 = await pdf.getPage(1);
    expect(p1.view.map((v) => Math.round(v))).toEqual([0, 0, 595, 842]);
    const toc = await text(pdf, 1);
    expect(toc).toContain('Sumário');
    expect(toc).toContain('Página inicial');
    expect(toc).toContain('p. 2');
    expect(toc).toContain('p. 3');
    expect(toc).toContain('p. 6');
    expect(toc).toContain('não capturada: pede login');
    // fora do alfabeto latino vira "?" no texto da página
    expect(toc).toContain('Café ? ?? (loja)');

    // links do sumário levam à primeira página de cada captura (a que falhou não tem link)
    const annots = await p1.getAnnotations();
    const links = annots.filter((a) => a.subtype === 'Link');
    expect(links.length).toBe(3);
    const targets = await Promise.all(links.map(async (a) => pdf.getPageIndex((a.dest as unknown[])[0] as { num: number; gen: number })));
    expect(targets).toEqual([1, 2, 5]);

    // marcadores: título completo em Unicode
    const outline = await pdf.getOutline();
    expect(outline.map((o) => o.title)).toEqual(['Sumário', '01. Página inicial', '03. Café ☕ 東京 (loja)', `04. ${O}/celular`]);
    const outTargets = await Promise.all(outline.map(async (o) => pdf.getPageIndex((o.dest as unknown[])[0] as { num: number; gen: number })));
    expect(outTargets).toEqual([0, 1, 2, 5]);

    // página capturada: largura = 1440 px × 0,75 = 1080 pt; cabeçalho com URL clicável
    const p2 = await pdf.getPage(2);
    expect(Math.round(p2.view[2])).toBe(1080);
    const t2 = await text(pdf, 2);
    expect(t2).toContain('Página inicial');
    expect(t2).toContain(`${O}/`);
    expect(t2).toContain('Capturada em 07/12/2026 15:30');
    expect(t2).not.toContain('parte');
    const a2 = (await p2.getAnnotations()).filter((a) => a.subtype === 'Link');
    expect(a2.map((a) => a.url)).toEqual([`${O}/`]);

    // página alta dividida: "parte X de 3" e alturas dentro do limite
    expect(await text(pdf, 3)).toContain('parte 1 de 3');
    expect(await text(pdf, 5)).toContain('parte 3 de 3');
    for (let p = 1; p <= pdf.numPages; p++) {
      const pg = await pdf.getPage(p);
      expect(pg.view[3]).toBeLessThanOrEqual(MAX_PAGE_PT);
    }
    const a3 = (await (await pdf.getPage(3)).getAnnotations()).filter((a) => a.subtype === 'Link');
    expect(a3.map((a) => a.url)).toEqual([`${O}/loja?x=(1)`]);

    // celular: 390 px → 292,5 pt; sem título, usa a URL
    const p6 = await pdf.getPage(6);
    expect(p6.view[2]).toBeCloseTo(292.5, 1);
    expect(await text(pdf, 6)).toContain(`${O}/celular`);

    const meta = await pdf.getMetadata();
    expect((meta.info as Record<string, unknown>).Title).toBe('Capturas de exemplo.com.br');

    const info = pdfinfo(bytes);
    if (info !== null) {
      expect(info).toMatch(/Pages:\s+6/);
      expect(info).toMatch(/Title:\s+Capturas de exemplo.com.br/);
    }
  });

  it('a imagem da parte é escrita uma vez só, mesmo dividida em várias páginas', async () => {
    const bytes = await build(doc(items), () => RED);
    const s = new TextDecoder('latin1').decode(bytes);
    // 4 partes com sucesso = 4 objetos de imagem
    expect(s.match(/\/Subtype \/Image/g)!.length).toBe(4);
    // páginas 4 e 5 (fatias da mesma parte) usam o mesmo objeto
    const refs = [...s.matchAll(/\/XObject << \/Im0 (\d+) 0 R >>/g)].map((m) => m[1]);
    expect(refs.length).toBe(5);
    expect(refs[2]).toBe(refs[3]);
  });

  it('muitas páginas: sumário em várias folhas, com a continuação', async () => {
    const many: PdfItemPlan[] = Array.from({ length: TOC_PER_PAGE * 2 + 3 }, (_, i) => ({
      n: i + 1,
      title: `Página ${i + 1}`,
      url: `${O}/p/${i + 1}`,
      date: '07/12/2026',
      ok: i % 10 !== 9,
      failText: 'não capturada: erro 404',
      cssWidth: 768,
      parts: i % 10 !== 9 ? [{ w: 768, h: 2000 }] : [],
    }));
    const bytes = await build(doc(many), () => GRAY);
    const pdf = await open(bytes);
    const okCount = many.filter((m) => m.ok).length;
    expect(pdf.numPages).toBe(3 + okCount);
    expect(await text(pdf, 2)).toContain('Sumário (continuação)');
    const links = (await (await pdf.getPage(3)).getAnnotations()).filter((a) => a.subtype === 'Link');
    const last = links[links.length - 1];
    expect(await pdf.getPageIndex((last.dest as unknown[])[0] as { num: number; gen: number })).toBe(pdf.numPages - 1);
    expect((await pdf.getOutline()).length).toBe(1 + okCount);
    const info = pdfinfo(bytes);
    if (info !== null) expect(info).toMatch(new RegExp(`Pages:\\s+${3 + okCount}`));
  });

  it('JPEG inválido interrompe com erro claro', async () => {
    await expect(build(doc(items.slice(0, 1)), () => new Uint8Array([1, 2, 3]))).rejects.toThrow('pdf-jpeg-invalido:0:0');
  });
});
