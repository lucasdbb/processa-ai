// Exportação na página da extensão: ZIP (PNG ou JPEG + index.csv) e PDF. Lê as imagens
// do banco local uma por vez (nunca o lote inteiro na memória) e entrega Blobs para
// baixar com <a download> (sem a permissão "downloads").

import type { Batch, CaptureItem } from '../shared/types';
import { getPart } from '../shared/db';
import { formatDateTime, locale, t } from '../shared/i18n';
import { buildCsv, type CsvRow } from './csv';
import { archiveName, itemBaseName, partFileName, singleName } from './names';
import { writePdf, type PdfItemPlan } from './pdf';
import { BlobCollector, ZipVolumes } from './zip';

export interface ExportFile {
  name: string;
  blob: Blob;
}

export interface ExportOptions {
  batch: Batch;
  /** Todas as páginas do lote, na ordem (as que falharam entram no índice). */
  items: CaptureItem[];
  /** Formato das imagens no ZIP. */
  format: 'png' | 'jpeg';
  /** 10 a 100 (JPEG do ZIP e imagens do PDF). */
  jpegQuality: number;
  onProgress?(done: number, total: number): void;
  signal?: { aborted: boolean };
}

async function partBlob(it: CaptureItem, index: number): Promise<Blob> {
  const p = await getPart(it.id, it.rev, index);
  if (!p) throw new Error(`parte-faltando:${it.n}:${index}`);
  return p.blob;
}

/** PNG → JPEG (fundo branco: JPEG não tem transparência). */
export async function toJpeg(blob: Blob, quality: number): Promise<Blob> {
  const bmp = await createImageBitmap(blob);
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  const out = await c.convertToBlob({ type: 'image/jpeg', quality: Math.min(1, Math.max(0.1, quality / 100)) });
  c.width = 1;
  c.height = 1;
  return out;
}

export function failText(it: CaptureItem): string {
  // nomes de mensagem do chrome.i18n só aceitam letras, números, _ e @
  const reason = t(`fail_${(it.reason || 'capture').replace(/-/g, '_')}`);
  if (!it.detail) return reason;
  if (it.reason === 'http' || it.reason === 'other-site' || it.reason === 'timeout') return `${reason} (${it.detail})`;
  // erro técnico: mostra o começo da mensagem, ajuda a entender o que houve
  if (it.reason === 'capture' || it.reason === 'blocked') return `${reason}: ${it.detail.slice(0, 120)}`;
  return reason;
}

function hostOf(batch: Batch): string {
  try {
    return new URL(batch.startUrl).host;
  } catch {
    return 'site';
  }
}

function csvLabels() {
  return { n: t('csvN'), title: t('csvTitle'), url: t('csvUrl'), date: t('csvDate'), status: t('csvStatus'), files: t('csvFiles') };
}

/** ZIP com uma imagem por página (ou por parte) e o index.csv; divide em volumes se passar de ~3,9 GB. */
export async function exportZip(o: ExportOptions): Promise<ExportFile[]> {
  const loc = locale();
  const host = hostOf(o.batch);
  const date = new Date(o.batch.createdAt);
  const ext = o.format === 'jpeg' ? 'jpg' : 'png';
  const sep = loc === 'en' ? ',' : ';';
  const enc = new TextEncoder();
  const collectors = new Map<number, BlobCollector>();
  const rows = new Map<number, CsvRow[]>();
  const done: Array<{ volume: number; blob: Blob }> = [];
  const vz = new ZipVolumes({
    open(v) {
      const c = new BlobCollector();
      collectors.set(v, c);
      rows.set(v, []);
      return c.push;
    },
    close(v) {
      return [{ name: 'index.csv', data: enc.encode(buildCsv(rows.get(v) || [], csvLabels(), sep)), compress: true, mtime: date }];
    },
    closed(v) {
      done.push({ volume: v, blob: collectors.get(v)!.blob('application/zip') });
      collectors.delete(v);
    },
  });
  const total = o.items.length;
  for (let i = 0; i < total; i++) {
    if (o.signal?.aborted) throw new Error('cancelado');
    const it = o.items[i];
    const n = i + 1;
    if (it.status !== 'ok' || !it.parts.length) {
      const vol = vz.reserve([]);
      rows.get(vol)!.push({ n, title: it.title, url: it.url, date: '', status: failText(it), files: [] });
      o.onProgress?.(n, total);
      continue;
    }
    const base = itemBaseName(n, total, it.url, host);
    const files: Array<{ name: string; data: Uint8Array }> = [];
    for (let p = 0; p < it.parts.length; p++) {
      let blob = await partBlob(it, p);
      if (o.format === 'jpeg') blob = await toJpeg(blob, o.jpegQuality);
      files.push({ name: partFileName(base, p, it.parts.length, ext, loc), data: new Uint8Array(await blob.arrayBuffer()) });
    }
    const vol = vz.reserve(files.map((f) => ({ name: f.name, bytes: f.data.length })));
    const mtime = new Date(it.capturedAt ?? o.batch.createdAt);
    for (const f of files) vz.add({ name: f.name, data: f.data, compress: false, mtime });
    rows.get(vol)!.push({ n, title: it.title, url: it.url, date: it.capturedAt ? formatDateTime(it.capturedAt) : '', status: t('statusOk'), files: files.map((f) => f.name) });
    o.onProgress?.(n, total);
  }
  const count = vz.finish();
  return done.map((d) => ({ name: archiveName(host, date, 'zip', count > 1 ? d.volume : 0), blob: d.blob }));
}

/** PDF: sumário clicável, uma página por captura (partes nas páginas seguintes) e marcadores. */
export async function exportPdf(o: Omit<ExportOptions, 'format'>): Promise<ExportFile> {
  const host = hostOf(o.batch);
  const date = new Date(o.batch.createdAt);
  const okCount = o.items.filter((it) => it.status === 'ok').length;
  const failCount = o.items.length - okCount;
  const plan: PdfItemPlan[] = o.items.map((it, i) => ({
    n: i + 1,
    title: it.title,
    url: it.url,
    date: it.capturedAt ? formatDateTime(it.capturedAt) : '',
    ok: it.status === 'ok' && it.parts.length > 0,
    failText: it.status === 'ok' ? undefined : failText(it),
    cssWidth: it.cssWidth || Math.round((it.parts[0]?.w || 1440) / (it.scale || 1)),
    parts: it.parts,
  }));
  const subtitle = [host, t('pdfCount', [okCount]), failCount ? t('pdfFailedCount', [failCount]) : '', formatDateTime(o.batch.createdAt)].filter(Boolean).join(' · ');
  const collector = new BlobCollector();
  let partsDone = 0;
  const partsTotal = plan.reduce((s, p) => s + (p.ok ? p.parts.length : 0), 0);
  await writePdf(
    {
      title: t('pdfDocTitle', [host]),
      lang: locale(),
      producer: t('extShortName'),
      creationDate: new Date(),
      items: plan,
      labels: {
        toc: t('pdfToc'),
        tocMore: t('pdfTocMore'),
        subtitle,
        captured: (d) => t('pdfCaptured', [d]),
        part: (i, n) => t('pdfPart', [i, n]),
        page: (p) => t('pdfPage', [p]),
      },
    },
    async (item, part) => {
      if (o.signal?.aborted) throw new Error('cancelado');
      const jpg = await toJpeg(await partBlob(o.items[item], part), o.jpegQuality);
      o.onProgress?.(++partsDone, partsTotal);
      return new Uint8Array(await jpg.arrayBuffer());
    },
    collector.push,
  );
  return { name: archiveName(host, date, 'pdf'), blob: collector.blob('application/pdf') };
}

/** Uma captura só: a imagem (ou um ZIP das partes, se a página foi dividida). */
export async function exportSingle(o: ExportOptions & { item: CaptureItem }): Promise<ExportFile> {
  const it = o.item;
  const ext = o.format === 'jpeg' ? 'jpg' : 'png';
  const date = new Date(it.capturedAt ?? o.batch.createdAt);
  if (it.parts.length === 1) {
    let blob = await partBlob(it, 0);
    if (o.format === 'jpeg') blob = await toJpeg(blob, o.jpegQuality);
    return { name: singleName(it.url, date, ext), blob };
  }
  const [zip] = await exportZip({ ...o, items: [it] });
  return { name: singleName(it.url, date, 'zip'), blob: zip.blob };
}

/** Baixa um Blob pela página da extensão. */
export function downloadBlob(file: ExportFile): void {
  const url = URL.createObjectURL(file.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // o download já leu o Blob; a URL some depois de um tempo
  setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000);
}
