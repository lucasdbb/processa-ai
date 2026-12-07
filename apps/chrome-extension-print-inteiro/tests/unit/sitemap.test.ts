import { describe, expect, it } from 'vitest';
import { gzipSync } from 'node:zlib';
import { gunzip, isGzip, parseSitemap } from '../../src/discovery/sitemap';
import { parseRobots, robotsAllows, ROBOTS_ALLOW_ALL, ROBOTS_DISALLOW_ALL } from '../../src/discovery/robots';

describe('robots.txt', () => {
  it('lê as linhas Sitemap em qualquer lugar do arquivo, absolutas e sem repetir', () => {
    const r = parseRobots(
      ['# comentário', 'Sitemap: https://exemplo.com.br/sitemap_index.xml', 'User-agent: *', 'Disallow: /admin', 'sitemap:/sitemap-extra.xml', 'SITEMAP: https://exemplo.com.br/sitemap_index.xml'].join('\r\n'),
      'https://exemplo.com.br/robots.txt',
    );
    expect(r.sitemaps).toEqual(['https://exemplo.com.br/sitemap_index.xml', 'https://exemplo.com.br/sitemap-extra.xml']);
  });

  it('usa só os grupos "User-agent: *", juntando os que se repetem', () => {
    const r = parseRobots(
      [
        'User-agent: Googlebot',
        'Disallow: /so-google',
        '',
        'User-agent: *',
        'Disallow: /privado/',
        'Allow: /privado/publico',
        '',
        'User-agent: Bingbot',
        'User-agent: *',
        'Disallow: /tmp # comentário no fim',
        'User-agent: OutroBot',
        'Disallow: /',
      ].join('\n'),
      'https://exemplo.com.br/robots.txt',
    );
    expect(r.rules.map((x) => `${x.allow ? 'A' : 'D'} ${x.pattern}`)).toEqual(['D /privado/', 'A /privado/publico', 'D /tmp']);
    expect(robotsAllows(r, '/so-google')).toBe(true);
    expect(robotsAllows(r, '/privado/x')).toBe(false);
    expect(robotsAllows(r, '/privado/publico/x')).toBe(true);
    expect(robotsAllows(r, '/tmp/a')).toBe(false);
    expect(robotsAllows(r, '/blog')).toBe(true);
  });

  it('regra mais longa vence; empate fica com Allow; * e $ funcionam', () => {
    const r = parseRobots(['User-agent: *', 'Disallow: /*.php$', 'Disallow: /busca', 'Allow: /busca', 'Disallow: /loja/*/carrinho', 'Disallow:'].join('\n'), 'https://x.com/robots.txt');
    expect(robotsAllows(r, '/index.php')).toBe(false);
    expect(robotsAllows(r, '/index.php?x=1')).toBe(true);
    expect(robotsAllows(r, '/busca?q=a')).toBe(true);
    expect(robotsAllows(r, '/loja/camisas/carrinho')).toBe(false);
    expect(robotsAllows(r, '/loja/camisas')).toBe(true);
    // "Disallow:" vazio não proíbe nada
    expect(r.rules.length).toBe(4);
  });

  it('caracteres especiais do padrão não viram expressão regular', () => {
    const r = parseRobots('User-agent: *\nDisallow: /a+b(c)', 'https://x.com/robots.txt');
    expect(robotsAllows(r, '/a+b(c)/d')).toBe(false);
    expect(robotsAllows(r, '/aab(c)')).toBe(true);
  });

  it('sem arquivo libera tudo; arquivo inacessível proíbe tudo, menos o próprio robots.txt', () => {
    expect(robotsAllows(ROBOTS_ALLOW_ALL, '/qualquer')).toBe(true);
    expect(robotsAllows(ROBOTS_DISALLOW_ALL, '/')).toBe(false);
    expect(robotsAllows(ROBOTS_DISALLOW_ALL, '/blog/post')).toBe(false);
    expect(robotsAllows(ROBOTS_DISALLOW_ALL, '/robots.txt')).toBe(true);
  });
});

describe('sitemap', () => {
  it('lê uma lista de páginas (urlset) com namespace, entidades e CDATA', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
  <url><loc>https://exemplo.com.br/</loc><lastmod>2026-01-01</lastmod></url>
  <url><loc> https://exemplo.com.br/busca?a=1&amp;b=2 </loc></url>
  <url><loc><![CDATA[https://exemplo.com.br/sobre]]></loc><image:image><image:loc>https://exemplo.com.br/foto.jpg</image:loc></image:image></url>
  <url><loc>https://exemplo.com.br/caf&#233;</loc></url>
  <url><loc>https://exemplo.com.br/</loc></url>
</urlset>`;
    const p = parseSitemap(xml, 'https://exemplo.com.br/sitemap.xml');
    expect(p.kind).toBe('urlset');
    // a foto (image:loc) também é um <loc>: a descoberta a filtra depois, como arquivo
    expect(p.locs).toEqual([
      'https://exemplo.com.br/',
      'https://exemplo.com.br/busca?a=1&b=2',
      'https://exemplo.com.br/sobre',
      'https://exemplo.com.br/foto.jpg',
      'https://exemplo.com.br/caf%C3%A9',
    ]);
  });

  it('lê um índice de sitemaps, inclusive com prefixo de namespace', () => {
    const xml = `<?xml version="1.0"?>
<sm:sitemapindex xmlns:sm="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sm:sitemap><sm:loc>https://exemplo.com.br/sitemap-paginas.xml</sm:loc></sm:sitemap>
  <sm:sitemap><sm:loc>/sitemap-blog.xml.gz</sm:loc></sm:sitemap>
</sm:sitemapindex>`;
    const p = parseSitemap(xml, 'https://exemplo.com.br/sitemap_index.xml');
    expect(p.kind).toBe('index');
    expect(p.locs).toEqual(['https://exemplo.com.br/sitemap-paginas.xml', 'https://exemplo.com.br/sitemap-blog.xml.gz']);
  });

  it('HTML (página "não encontrada" com código 200) não é sitemap', () => {
    const p = parseSitemap('<!doctype html><html><body><a href="/x">x</a></body></html>', 'https://exemplo.com.br/sitemap.xml');
    expect(p.kind).toBe('unknown');
    expect(p.locs).toEqual([]);
  });

  it('respeita o máximo de URLs', () => {
    const body = Array.from({ length: 30 }, (_, i) => `<url><loc>https://x.com/p${i}</loc></url>`).join('');
    const p = parseSitemap(`<urlset>${body}</urlset>`, 'https://x.com/sitemap.xml', 10);
    expect(p.locs.length).toBe(10);
  });

  it('descompacta .gz e reconhece a assinatura', async () => {
    const xml = '<urlset><url><loc>https://x.com/a</loc></url></urlset>';
    const gz = new Uint8Array(gzipSync(Buffer.from(xml)));
    expect(isGzip(gz)).toBe(true);
    expect(isGzip(new TextEncoder().encode(xml))).toBe(false);
    const out = await gunzip(gz);
    expect(new TextDecoder().decode(out)).toBe(xml);
  });

  it('recusa .gz que descompacta além do limite (bomba de compressão)', async () => {
    const gz = new Uint8Array(gzipSync(Buffer.alloc(2 * 1024 * 1024, 0x61)));
    expect(gz.length).toBeLessThan(10000);
    await expect(gunzip(gz, 1024 * 1024)).rejects.toThrow('sitemap-grande-demais');
  });

  it('.gz corrompido dá erro (a descoberta anota e segue)', async () => {
    const bad = new Uint8Array([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 3, 1, 2, 3, 4, 5]);
    await expect(gunzip(bad)).rejects.toThrow();
  });
});
