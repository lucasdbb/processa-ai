import { describe, expect, it } from 'vitest';
import { gzipSync } from 'node:zlib';
import { discover, type DiscoverDeps, type Fetched, type ParsedHtml } from '../../src/discovery/discover';

// Site falso em memória. Cada pedido fica registrado em `log`, para provar o que a
// descoberta buscou (e, principalmente, o que ela NUNCA buscou).

interface FakePage {
  status?: number;
  type?: string;
  body?: string | Uint8Array;
  /** Redireciona para esta URL (absoluta). */
  redirect?: string;
}

function html(title: string, links: string[], extra = ''): FakePage {
  return { type: 'text/html; charset=utf-8', body: `<html><head><title>${title}</title>${extra}</head><body>${links.map((h) => `<a href="${h}">${h}</a>`).join(' ')}</body></html>` };
}

function fakeSite(pages: Record<string, FakePage>) {
  const log: string[] = [];
  let sleeps = 0;
  const deps: DiscoverDeps = {
    async fetch(url) {
      log.push(url);
      let u = url;
      for (let hops = 0; hops < 5; hops++) {
        const p = pages[u];
        if (!p) return { ok: false, status: 404, url: u, type: 'text/html', body: new TextEncoder().encode('não encontrada') };
        if (p.redirect) {
          u = p.redirect;
          continue;
        }
        const status = p.status ?? 200;
        const body = typeof p.body === 'string' ? new TextEncoder().encode(p.body) : (p.body ?? null);
        return { ok: status >= 200 && status < 300, status, url: u, type: p.type ?? 'text/html', body } satisfies Fetched;
      }
      return { ok: false, status: 0, url: u, type: '', body: null };
    },
    parseHtml(text): ParsedHtml {
      const title = /<title>([\s\S]*?)<\/title>/i.exec(text)?.[1] ?? '';
      const baseHref = /<base\s+href="([^"]+)"/i.exec(text)?.[1];
      const links = [...text.matchAll(/<a\s+href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => ({ href: m[1], text: m[2] }));
      return { title, links, baseHref };
    },
    async sleep() {
      sleeps++;
    },
  };
  return { deps, log, sleeps: () => sleeps };
}

const O = 'https://exemplo.com.br';

describe('descoberta', () => {
  it('sem permissão: só os links da página, filtrados e sem nenhum pedido ao site', async () => {
    const { deps, log } = fakeSite({});
    const r = await discover(
      {
        startUrl: `${O}/`,
        startTitle: 'Início',
        pageLinks: [
          { href: `${O}/blog/`, text: 'Blog' },
          { href: `${O}/blog#comentarios`, text: 'Blog de novo' },
          { href: `${O}/produtos?utm_source=x`, text: 'Produtos' },
          { href: `${O}/sair`, text: 'Sair' },
          { href: `${O}/conta/excluir`, text: 'Excluir conta' },
          { href: `${O}/catalogo.pdf`, text: 'Catálogo' },
          { href: 'mailto:contato@exemplo.com.br', text: 'E-mail' },
          { href: 'https://outro-site.com/', text: 'Parceiro' },
          { href: 'https://blog.exemplo.com.br/', text: 'Subdomínio' },
        ],
        depth: 3,
        subdomains: false,
        canFetch: false,
      },
      deps,
    );
    expect(log).toEqual([]);
    expect(r.pages.map((p) => p.url)).toEqual([`${O}/`, `${O}/blog`, `${O}/produtos`]);
    expect(r.pages[0].title).toBe('Início');
    expect(r.pages[0].depth).toBe(0);
    expect(r.excluded).toEqual({ scheme: 1, file: 1, danger: 2, external: 2, invalid: 0 });
    expect(r.dangerSamples).toEqual([`${O}/sair`, `${O}/conta/excluir`]);
    expect(r.notes).toContain('sem-permissao');
  });

  it('robots → índice de sitemaps → sitemap comum e .gz', async () => {
    const urlset = (paths: string[]) => `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map((p) => `<url><loc>${O}${p}</loc></url>`).join('')}</urlset>`;
    const { deps, log } = fakeSite({
      [`${O}/robots.txt`]: { type: 'text/plain', body: `User-agent: *\nDisallow:\nSitemap: ${O}/sitemap_index.xml\nSitemap: https://cdn.outro.com/sitemap.xml` },
      [`${O}/sitemap_index.xml`]: {
        type: 'application/xml',
        body: `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>${O}/sitemap-paginas.xml</loc></sitemap><sitemap><loc>${O}/sitemap-blog.xml.gz</loc></sitemap></sitemapindex>`,
      },
      [`${O}/sitemap-paginas.xml`]: { type: 'application/xml', body: urlset(['/', '/sobre', '/contato', '/sair']) },
      [`${O}/sitemap-blog.xml.gz`]: { type: 'application/gzip', body: new Uint8Array(gzipSync(Buffer.from(urlset(['/blog/post-1', '/blog/post-2/'])))) },
    });
    const r = await discover({ startUrl: `${O}/`, pageLinks: [], depth: 1, subdomains: false, canFetch: true }, deps);
    expect(r.sitemaps).toEqual([`${O}/sitemap_index.xml`, `${O}/sitemap-paginas.xml`, `${O}/sitemap-blog.xml.gz`]);
    expect(r.pages.map((p) => p.url)).toEqual([`${O}/`, `${O}/blog/post-1`, `${O}/blog/post-2`, `${O}/contato`, `${O}/sobre`]);
    expect(r.pages.find((p) => p.url === `${O}/sobre`)!.sources).toEqual(['sitemap']);
    // o sitemap de outro host não é buscado; /sair veio do sitemap e foi barrado sem pedido
    expect(log.some((u) => u.includes('outro.com'))).toBe(false);
    expect(log.some((u) => u.endsWith('/sair'))).toBe(false);
    expect(r.notes).toContain('sitemap-fora:cdn.outro.com');
    expect(r.excluded.danger).toBe(1);
  });

  it('sem "Sitemap:" no robots.txt, tenta /sitemap.xml e /sitemap_index.xml; HTML com 200 não conta', async () => {
    const { deps, log } = fakeSite({
      [`${O}/sitemap.xml`]: html('Página não encontrada', []),
    });
    const r = await discover({ startUrl: `${O}/`, pageLinks: [], depth: 1, subdomains: false, canFetch: true }, deps);
    // por último, sem links na captura, a própria página de partida (aqui, 404)
    expect(log).toEqual([`${O}/robots.txt`, `${O}/sitemap.xml`, `${O}/sitemap_index.xml`, `${O}/`]);
    expect(r.sitemaps).toEqual([]);
    expect(r.pages.map((p) => p.url)).toEqual([`${O}/`]);
  });

  it('rastreio na profundidade 2: lê as páginas dos links e junta os links delas, sem ir além', async () => {
    const { deps, log } = fakeSite({
      [`${O}/robots.txt`]: { type: 'text/plain', body: 'User-agent: *\nDisallow: /privado/' },
      [`${O}/blog`]: html('Blog da Empresa', ['/blog/post-1', '/blog/post-2', '/logout', '/blog/post-1#topo', 'https://outro.com/x']),
      [`${O}/produtos`]: html('Produtos', ['/produtos/cadeira', '/produtos/mesa?utm_campaign=z', '/carrinho/remover?id=3']),
      [`${O}/blog/post-1`]: html('Post 1', ['/nivel-3']),
      [`${O}/privado/area`]: html('Privado', ['/privado/segredo']),
    });
    const r = await discover(
      {
        startUrl: `${O}/`,
        pageLinks: [
          { href: '/blog', text: 'Blog' },
          { href: '/produtos', text: 'Produtos' },
          { href: '/privado/area', text: 'Área' },
        ].map((l) => ({ ...l, href: new URL(l.href, O).href })),
        depth: 2,
        subdomains: false,
        canFetch: true,
      },
      deps,
    );
    const urls = r.pages.map((p) => p.url);
    expect(urls).toContain(`${O}/blog/post-1`);
    expect(urls).toContain(`${O}/produtos/mesa`);
    // profundidade 2: os links das páginas do nível 2 não entram
    expect(urls).not.toContain(`${O}/nivel-3`);
    expect(log).not.toContain(`${O}/blog/post-1`);
    // o título lido no HTML substitui o texto do link
    expect(r.pages.find((p) => p.url === `${O}/blog`)!.title).toBe('Blog da Empresa');
    expect(r.pages.find((p) => p.url === `${O}/blog/post-1`)!.depth).toBe(2);
    // robots.txt: /privado/area fica na lista (o usuário pode escolher), mas não é lida
    expect(urls).toContain(`${O}/privado/area`);
    expect(log).not.toContain(`${O}/privado/area`);
    expect(r.notes).toContain('robots-bloqueou:1');
    // nada perigoso foi pedido
    expect(log.filter((u) => /logout|remover|sair/.test(u))).toEqual([]);
    expect(r.excluded.danger).toBe(2);
    expect(r.crawled).toBe(2);
  });

  it('profundidade 3 vai um nível além', async () => {
    const { deps } = fakeSite({
      [`${O}/a`]: html('A', ['/b']),
      [`${O}/b`]: html('B', ['/c']),
      [`${O}/c`]: html('C', ['/d']),
    });
    const r = await discover({ startUrl: `${O}/`, pageLinks: [{ href: `${O}/a`, text: 'A' }], depth: 3, subdomains: false, canFetch: true }, deps);
    expect(r.pages.map((p) => [p.url, p.depth])).toEqual([
      [`${O}/`, 0],
      [`${O}/a`, 1],
      [`${O}/b`, 2],
      [`${O}/c`, 3],
    ]);
  });

  it('robots.txt inacessível (erro 503): não rastreia, mas lê o sitemap e os links', async () => {
    const { deps, log } = fakeSite({
      [`${O}/robots.txt`]: { status: 503, body: 'fora do ar' },
      [`${O}/sitemap.xml`]: { type: 'application/xml', body: `<urlset><url><loc>${O}/sobre</loc></url></urlset>` },
      [`${O}/blog`]: html('Blog', ['/blog/post-1']),
    });
    const r = await discover({ startUrl: `${O}/`, pageLinks: [{ href: `${O}/blog`, text: 'Blog' }], depth: 2, subdomains: false, canFetch: true }, deps);
    expect(log).not.toContain(`${O}/blog`);
    expect(r.pages.map((p) => p.url)).toEqual([`${O}/`, `${O}/blog`, `${O}/sobre`]);
    expect(r.notes).toContain('robots-inacessivel');
  });

  it('não lê os links de uma página que redireciona para outro site', async () => {
    const { deps } = fakeSite({
      [`${O}/loja`]: { redirect: 'https://loja-parceira.com/' },
      ['https://loja-parceira.com/']: html('Parceira', ['/produto-de-la']),
    });
    const r = await discover({ startUrl: `${O}/`, pageLinks: [{ href: `${O}/loja`, text: 'Loja' }], depth: 2, subdomains: false, canFetch: true }, deps);
    expect(r.pages.map((p) => p.url)).toEqual([`${O}/`, `${O}/loja`]);
  });

  it('respeita <base href> nos links relativos', async () => {
    const { deps } = fakeSite({
      [`${O}/docs/inicio`]: html('Docs', ['guia', 'api/ref'], `<base href="${O}/docs/v2/">`),
    });
    const r = await discover({ startUrl: `${O}/`, pageLinks: [{ href: `${O}/docs/inicio`, text: 'Docs' }], depth: 2, subdomains: false, canFetch: true }, deps);
    expect(r.pages.map((p) => p.url)).toEqual([`${O}/`, `${O}/docs/inicio`, `${O}/docs/v2/api/ref`, `${O}/docs/v2/guia`]);
  });

  it('link http:// do mesmo host num site https:// vira https://', async () => {
    const { deps } = fakeSite({
      [`${O}/robots.txt`]: { type: 'text/plain', body: 'Sitemap: http://exemplo.com.br/sitemap.xml' },
      [`${O}/sitemap.xml`]: { type: 'application/xml', body: '<urlset><url><loc>http://exemplo.com.br/antiga</loc></url></urlset>' },
    });
    const r = await discover({ startUrl: `${O}/`, pageLinks: [{ href: 'http://exemplo.com.br/contato', text: 'Contato' }], depth: 1, subdomains: false, canFetch: true }, deps);
    expect(r.pages.map((p) => p.url)).toEqual([`${O}/`, `${O}/antiga`, `${O}/contato`]);
    expect(r.sitemaps).toEqual([`${O}/sitemap.xml`]);
  });

  it('subdomínios entram só com a opção ligada', async () => {
    const links = [
      { href: 'https://blog.exemplo.com.br/post', text: 'Post' },
      { href: 'https://exemplo.com.br.golpe.com/', text: 'Golpe' },
      { href: 'https://loja.exemplo.com.br/', text: 'Loja' },
    ];
    const { deps } = fakeSite({});
    const sem = await discover({ startUrl: 'https://www.exemplo.com.br/', pageLinks: links, depth: 1, subdomains: false, canFetch: false }, deps);
    expect(sem.pages.map((p) => p.url)).toEqual(['https://www.exemplo.com.br/']);
    const com = await discover({ startUrl: 'https://www.exemplo.com.br/', pageLinks: links, depth: 1, subdomains: true, canFetch: false }, deps);
    expect(com.pages.map((p) => p.url)).toEqual(['https://www.exemplo.com.br/', 'https://blog.exemplo.com.br/post', 'https://loja.exemplo.com.br/']);
    expect(com.excluded.external).toBe(1);
  });

  it('limite de leituras do rastreio, pausa entre pedidos e interrupção', async () => {
    const many = Array.from({ length: 40 }, (_, i) => `/p${i}`);
    const pages: Record<string, FakePage> = {};
    for (const p of many) pages[`${O}${p}`] = html(p, [`${p}/filho`]);
    const site = fakeSite(pages);
    const r = await discover(
      { startUrl: `${O}/`, pageLinks: many.map((p) => ({ href: `${O}${p}`, text: p })), depth: 2, subdomains: false, canFetch: true, maxCrawl: 10 },
      site.deps,
    );
    expect(r.crawled).toBe(10);
    expect(r.notes).toContain('limite-de-rastreio');
    expect(site.sleeps()).toBeGreaterThanOrEqual(10);

    const signal = { aborted: false };
    const site2 = fakeSite(pages);
    let calls = 0;
    const origFetch = site2.deps.fetch;
    site2.deps.fetch = async (url, o) => {
      if (++calls === 6) signal.aborted = true;
      return origFetch(url, o);
    };
    const r2 = await discover({ startUrl: `${O}/`, pageLinks: many.map((p) => ({ href: `${O}${p}`, text: p })), depth: 2, subdomains: false, canFetch: true, signal }, site2.deps);
    expect(r2.notes).toContain('interrompida');
    expect(calls).toBeLessThan(10);
  });

  it('começando num caminho (/news/), lê primeiro os sitemaps desse caminho', async () => {
    const urlset = (paths: string[]) => `<urlset>${paths.map((p) => `<url><loc>${O}${p}</loc></url>`).join('')}</urlset>`;
    const { deps, log } = fakeSite({
      [`${O}/robots.txt`]: { type: 'text/plain', body: `Sitemap: ${O}/sitemap.xml\nSitemap: ${O}/plugins/sitemap.xml\nSitemap: ${O}/news/sitemap.xml` },
      [`${O}/sitemap.xml`]: { type: 'application/xml', body: urlset(Array.from({ length: 30 }, (_, i) => `/anexo-${i}-mp4`)) },
      [`${O}/plugins/sitemap.xml`]: { type: 'application/xml', body: urlset(['/plugins/a']) },
      [`${O}/news/sitemap.xml`]: { type: 'application/xml', body: urlset(['/news/post-1', '/news/post-2']) },
    });
    const r = await discover({ startUrl: `${O}/news/`, pageLinks: [], depth: 1, subdomains: false, canFetch: true, maxPages: 10 }, deps);
    const sitemapsRead = log.filter((u) => u.endsWith('sitemap.xml'));
    expect(sitemapsRead[0]).toBe(`${O}/news/sitemap.xml`);
    expect(r.pages.map((p) => p.url)).toContain(`${O}/news/post-2`);
  });

  it('para de ler sitemaps quando a lista chega ao limite de páginas', async () => {
    const urlset = (from: number) => `<urlset>${Array.from({ length: 50 }, (_, i) => `<url><loc>${O}/p${from + i}</loc></url>`).join('')}</urlset>`;
    const pages: Record<string, FakePage> = {
      [`${O}/robots.txt`]: { type: 'text/plain', body: `Sitemap: ${O}/indice.xml` },
      [`${O}/indice.xml`]: { type: 'application/xml', body: `<sitemapindex>${Array.from({ length: 10 }, (_, i) => `<sitemap><loc>${O}/s${i}.xml</loc></sitemap>`).join('')}</sitemapindex>` },
    };
    for (let i = 0; i < 10; i++) pages[`${O}/s${i}.xml`] = { type: 'application/xml', body: urlset(i * 50) };
    const { deps, log } = fakeSite(pages);
    const r = await discover({ startUrl: `${O}/`, pageLinks: [], depth: 1, subdomains: false, canFetch: true, maxPages: 120 }, deps);
    expect(r.pages.length).toBe(120);
    // 3 sitemaps bastam para 120 páginas (+ o índice); os outros 7 não são baixados
    expect(log.filter((u) => /\/s\d\.xml$/.test(u)).length).toBe(3);
    expect(r.notes).toContain('limite-de-paginas');
  });

  it('sem links na captura: lê o HTML da própria página de partida', async () => {
    const { deps } = fakeSite({
      [`${O}/`]: html('Início', ['/servicos', '/sobre']),
      [`${O}/servicos`]: html('Serviços', ['/servicos/consultoria']),
    });
    const r = await discover({ startUrl: `${O}/`, pageLinks: [], depth: 2, subdomains: false, canFetch: true }, deps);
    expect(r.pages.map((p) => [p.url, p.depth])).toEqual([
      [`${O}/`, 0],
      [`${O}/servicos`, 1],
      [`${O}/servicos/consultoria`, 2],
      [`${O}/sobre`, 1],
    ]);
    expect(r.pages[0].title).toBe('Início');
  });
});
