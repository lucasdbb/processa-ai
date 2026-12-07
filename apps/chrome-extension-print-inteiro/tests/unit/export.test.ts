import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { archiveName, itemBaseName, padNumber, pageSlug, partFileName, singleName, slugify, stamp } from '../../src/export/names';
import { buildCsv, csvField } from '../../src/export/csv';
import { BlobCollector, ZipStream, ZipVolumes, type ZipFile } from '../../src/export/zip';

const H = 'exemplo.com.br';
const O = `https://${H}`;

describe('nomes de arquivo', () => {
  it('slug sem acento, minúsculo, só letras, números e hífen, cortado em fronteira de palavra', () => {
    expect(slugify('Promoções de Natal! (2026)')).toBe('promocoes-de-natal-2026');
    expect(slugify('  --Olá__mundo--  ')).toBe('ola-mundo');
    expect(slugify('東京')).toBe('');
    const long = slugify('palavra '.repeat(30), 40);
    expect(long.length).toBeLessThanOrEqual(40);
    expect(long.endsWith('-')).toBe(false);
    expect(long).toMatch(/^(palavra-)*palavra$/);
  });

  it('nome a partir do caminho; a raiz vira o site; outro host vai na frente', () => {
    expect(pageSlug(`${O}/blog/post-x`, H)).toBe('blog-post-x');
    expect(pageSlug(`${O}/`, H)).toBe('exemplo-com-br');
    expect(pageSlug(`${O}/sobre.html`, H)).toBe('sobre');
    expect(pageSlug(`${O}/promo%C3%A7%C3%B5es/natal`, H)).toBe('promocoes-natal');
    expect(pageSlug(`${O}/busca?q=cadeira&p=2`, H)).toBe('busca-q-cadeira-p-2');
    expect(pageSlug('https://blog.exemplo.com.br/post', H)).toBe('blog-exemplo-com-br-post');
  });

  it('número com zeros, parte e extensão (pt e en)', () => {
    expect(padNumber(3, 12)).toBe('03');
    expect(padNumber(3, 300)).toBe('003');
    expect(itemBaseName(3, 40, `${O}/blog/post-x`, H)).toBe('03-blog-post-x');
    expect(partFileName('03-blog-post-x', 0, 1, 'png', 'pt-BR')).toBe('03-blog-post-x.png');
    expect(partFileName('03-blog-post-x', 1, 3, 'jpg', 'pt-BR')).toBe('03-blog-post-x-parte-2-de-3.jpg');
    expect(partFileName('03-blog-post-x', 1, 3, 'jpg', 'en')).toBe('03-blog-post-x-part-2-of-3.jpg');
  });

  it('nomes do pacote e da captura avulsa, com data e hora locais', () => {
    const d = new Date(2026, 11, 7, 9, 5);
    expect(stamp(d)).toBe('2026-12-07_09-05');
    expect(archiveName(H, d, 'zip')).toBe('exemplo.com.br_2026-12-07_09-05.zip');
    expect(archiveName(H, d, 'zip', 2)).toBe('exemplo.com.br_2026-12-07_09-05-2.zip');
    expect(archiveName('localhost:8080', d, 'pdf')).toBe('localhost-8080_2026-12-07_09-05.pdf');
    expect(singleName(`${O}/blog/post-x`, d, 'png')).toBe('exemplo.com.br_blog-post-x_2026-12-07_09-05.png');
    expect(singleName(`${O}/`, d, 'png')).toBe('exemplo.com.br_2026-12-07_09-05.png');
  });

  it('nomes de um lote grande são únicos e seguros para Windows', () => {
    const names = Array.from({ length: 300 }, (_, i) => partFileName(itemBaseName(i + 1, 300, `${O}/p/${'x'.repeat(i % 7)}?a=${i % 3}`, H), 0, 1, 'png', 'pt-BR'));
    expect(new Set(names).size).toBe(300);
    for (const n of names) {
      expect(n).toMatch(/^[a-z0-9-]+\.png$/);
      expect(n.length).toBeLessThanOrEqual(100);
    }
  });
});

describe('index.csv', () => {
  const labels = { n: 'nº', title: 'título', url: 'URL', date: 'data', status: 'situação', files: 'arquivos' };

  it('cabeçalho, BOM, separador ";" em português e CRLF', () => {
    const csv = buildCsv(
      [
        { n: 1, title: 'Início', url: `${O}/`, date: '07/12/2026 15:30', status: 'ok', files: ['01-exemplo-com-br.png'] },
        { n: 2, title: 'Blog; notícias "novas"', url: `${O}/blog`, date: '', status: 'falhou: tempo esgotado', files: [] },
      ],
      labels,
      ';',
    );
    expect(csv.startsWith('﻿nº;título;URL;data;situação;arquivos\r\n')).toBe(true);
    expect(csv).toContain(`1;Início;${O}/;07/12/2026 15:30;ok;01-exemplo-com-br.png\r\n`);
    expect(csv).toContain(`2;"Blog; notícias ""novas""";${O}/blog;;falhou: tempo esgotado;\r\n`);
    expect(csv.endsWith('\r\n')).toBe(true);
  });

  it('em inglês usa vírgula; quebras de linha ficam entre aspas', () => {
    expect(csvField('a,b', ',')).toBe('"a,b"');
    expect(csvField('a;b', ',')).toBe('a;b');
    expect(csvField('linha 1\nlinha 2', ',')).toBe('"linha 1\nlinha 2"');
  });

  it('títulos que parecem fórmula ganham apóstrofo', () => {
    expect(csvField('=HYPERLINK("http://x")', ';')).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(csvField('+55 81 0000', ';')).toBe("'+55 81 0000");
    expect(csvField('-50% hoje', ';')).toBe("'-50% hoje");
    expect(csvField('@usuario', ';')).toBe("'@usuario");
    expect(csvField('Normal', ';')).toBe('Normal');
  });
});

/** Confere o ZIP com uma ferramenta independente (unzip -t), se houver no sistema. */
function unzipTest(bytes: Uint8Array): string | null {
  try {
    execFileSync('unzip', ['-v'], { stdio: 'ignore' });
  } catch {
    return null;
  }
  const dir = mkdtempSync(join(tmpdir(), 'pi-zip-'));
  try {
    const f = join(dir, 't.zip');
    writeFileSync(f, bytes);
    // -t testa as somas de verificação; -v lista método e data de cada arquivo
    return execFileSync('unzip', ['-t', f], { encoding: 'utf8' }) + execFileSync('unzip', ['-v', f], { encoding: 'utf8' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function collect(fn: (push: (c: Uint8Array) => void) => void): Promise<Uint8Array> {
  const c = new BlobCollector(100);
  fn(c.push);
  return new Uint8Array(await c.blob('application/zip').arrayBuffer());
}

describe('ZIP', () => {
  const png = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed) & 0xff);

  it('imagens guardadas sem recomprimir, CSV comprimido, conteúdo íntegro', async () => {
    const a = png(5000, 1);
    const b = png(7000, 2);
    const csv = new TextEncoder().encode('﻿nº;título\r\n'.repeat(50));
    const bytes = await collect((push) => {
      const z = new ZipStream(push);
      z.add({ name: '01-inicio.png', data: a, compress: false, mtime: new Date(2026, 11, 7, 15, 30) });
      z.add({ name: '02-blog.png', data: b, compress: false });
      z.add({ name: 'index.csv', data: csv, compress: true });
      z.end();
    });
    const files = unzipSync(bytes);
    expect(Object.keys(files)).toEqual(['01-inicio.png', '02-blog.png', 'index.csv']);
    expect(files['01-inicio.png']).toEqual(a);
    expect(files['02-blog.png']).toEqual(b);
    expect(strFromU8(files['index.csv'])).toBe(new TextDecoder().decode(csv));
    const report = unzipTest(bytes);
    if (report !== null) {
      expect(report).toMatch(/No errors detected/);
      // método "Stored" para as imagens e "Defl" para o CSV, e a data gravada
      expect(report).toMatch(/5000\s+Stored\s+5000\s+0%\s+(2026-12-07|12-07-2026) 15:30/);
      expect(report).toMatch(/Defl:N/);
    }
  });

  it('divide em volumes quando a próxima página não cabe; cada volume com o seu index.csv', async () => {
    const volumes: Record<number, BlobCollector> = {};
    const order: string[] = [];
    const v = new ZipVolumes(
      {
        open(n) {
          order.push(`abre ${n}`);
          volumes[n] = new BlobCollector();
          return volumes[n].push;
        },
        close(n): ZipFile[] {
          order.push(`index ${n}`);
          return [{ name: 'index.csv', data: new TextEncoder().encode(`volume ${n}`), compress: true }];
        },
        closed(n) {
          order.push(`fecha ${n}`);
        },
      },
      10_000,
    );
    // 5 páginas de 3 KB num limite de 10 KB: cabem 3 no primeiro volume, 2 no segundo
    // (a folga para o index.csv é 0 aqui)
    for (let i = 1; i <= 5; i++) {
      const name = `0${i}-pagina.png`;
      const vol = v.reserve([{ name, bytes: 3000 }], 0);
      expect(vol).toBe(Math.ceil(i / 3));
      v.add({ name, data: png(3000, i), compress: false });
    }
    expect(v.finish()).toBe(2);
    expect(order).toEqual(['abre 1', 'index 1', 'fecha 1', 'abre 2', 'index 2', 'fecha 2']);
    const z1 = unzipSync(new Uint8Array(await volumes[1].blob('application/zip').arrayBuffer()));
    const z2 = unzipSync(new Uint8Array(await volumes[2].blob('application/zip').arrayBuffer()));
    expect(Object.keys(z1)).toEqual(['01-pagina.png', '02-pagina.png', '03-pagina.png', 'index.csv']);
    expect(Object.keys(z2)).toEqual(['04-pagina.png', '05-pagina.png', 'index.csv']);
    expect(strFromU8(z2['index.csv'])).toBe('volume 2');
    expect(volumes[1].size).toBeLessThanOrEqual(10_000);
  });

  it('uma página maior que o limite fica sozinha num volume (não some)', async () => {
    const got: number[] = [];
    const v = new ZipVolumes({ open: () => () => undefined, close: () => [], closed: (n) => got.push(n) }, 1000);
    v.reserve([{ name: 'a.png', bytes: 5000 }], 0);
    v.add({ name: 'a.png', data: png(5000, 1), compress: false });
    v.reserve([{ name: 'b.png', bytes: 10 }], 0);
    v.add({ name: 'b.png', data: png(10, 1), compress: false });
    expect(v.finish()).toBe(2);
    expect(got).toEqual([1, 2]);
  });
});
