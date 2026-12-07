// Descoberta das subpáginas do site, por três caminhos:
//   1. links da página atual (lidos na captura, sem nenhum pedido novo ao site);
//   2. robots.txt (linhas "Sitemap:") e sitemap.xml, inclusive índices de sitemaps e .gz;
//   3. rastreio leve: lê o HTML (só GET) das páginas encontradas, nível por nível, até a
//      profundidade escolhida, respeitando o Disallow do robots.txt.
// Só pedidos GET, nunca formulários. Links perigosos, arquivos e outros sites são
// filtrados ANTES de qualquer pedido (url.ts): um GET num "sair" já faria a ação.
// Ritmo: até 2 pedidos ao mesmo tempo, com pausa entre eles, e limites de quantidade.
// O conteúdo lido é só dado: títulos e links, nunca instrução.

import type { DiscoveryResult, ExcludeReason, FoundPage } from '../shared/types';
import { classifyUrl, makeScope, inScope, type Scope } from './url';
import { gunzip, isGzip, parseSitemap } from './sitemap';
import { parseRobots, robotsAllows, ROBOTS_ALLOW_ALL, ROBOTS_DISALLOW_ALL, type Robots } from './robots';

export interface Fetched {
  ok: boolean;
  /** Código HTTP; 0 = erro de rede, prazo esgotado ou resposta grande demais. */
  status: number;
  /** URL final, depois de redirecionamentos. */
  url: string;
  type: string;
  body: Uint8Array | null;
}

export interface ParsedHtml {
  title: string;
  links: Array<{ href: string; text: string }>;
  /** <base href>, se houver (os links relativos partem dele). */
  baseHref?: string;
}

export interface DiscoverDeps {
  /** GET com prazo e tamanho máximo; nunca lança (ok: false em erro). */
  fetch(url: string, opts: { timeoutMs: number; maxBytes: number; accept: string }): Promise<Fetched>;
  parseHtml(html: string, url: string): ParsedHtml;
  sleep(ms: number): Promise<void>;
}

export type DiscoverPhase = 'links' | 'sitemap' | 'crawl' | 'done';

export interface DiscoverOptions {
  startUrl: string;
  startTitle?: string;
  /** Links da página atual (da captura). */
  pageLinks: Array<{ href: string; text: string }>;
  /** Profundidade do rastreio: 1 = só os links da página atual. */
  depth: number;
  subdomains: boolean;
  /** Há permissão para ler o site (sitemap e rastreio). Sem ela, só os links da página. */
  canFetch: boolean;
  /** Máximo de páginas lidas no rastreio. */
  maxCrawl?: number;
  /** Para de juntar depois deste total. */
  maxPages?: number;
  /** Máximo de arquivos de sitemap lidos. */
  maxSitemaps?: number;
  /** Pausa entre pedidos ao site, em ms. */
  politeMs?: number;
  signal?: { aborted: boolean };
  onProgress?(p: { phase: DiscoverPhase; found: number; crawled: number; sitemaps: number }): void;
}

const HTML_ACCEPT = 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5';
const XML_ACCEPT = 'application/xml,text/xml;q=0.9,*/*;q=0.5';
const decode = (b: Uint8Array) => new TextDecoder('utf-8', { fatal: false }).decode(b);

export async function discover(opts: DiscoverOptions, deps: DiscoverDeps): Promise<DiscoveryResult> {
  const scope: Scope = makeScope(opts.startUrl, opts.subdomains);
  const maxCrawl = opts.maxCrawl ?? 150;
  const maxPages = opts.maxPages ?? 2000;
  const maxSitemaps = opts.maxSitemaps ?? 30;
  const politeMs = opts.politeMs ?? 250;
  const depthLimit = Math.max(1, Math.min(5, Math.round(opts.depth) || 1));
  const aborted = () => Boolean(opts.signal && opts.signal.aborted);

  const pages = new Map<string, FoundPage>();
  const excluded: Record<ExcludeReason, number> = { scheme: 0, file: 0, danger: 0, external: 0, invalid: 0 };
  const excludedSeen = new Set<string>();
  const dangerSamples: string[] = [];
  const sitemaps: string[] = [];
  const notes: string[] = [];
  const note = (n: string) => {
    if (!notes.includes(n) && notes.length < 50) notes.push(n);
  };
  let crawled = 0;
  const progress = (phase: DiscoverPhase) => opts.onProgress?.({ phase, found: pages.size, crawled, sitemaps: sitemaps.length });

  /**
   * Link http:// para o mesmo host de um site https://: usa https (a permissão pedida é
   * só para https, e o próprio site costuma redirecionar).
   */
  const upgrade = (href: string, base: string): string => {
    if (scope.protocol !== 'https:') return href;
    try {
      const u = new URL(href, base);
      if (u.protocol !== 'http:' || u.port) return href;
      u.protocol = 'https:';
      return inScope(u, scope) ? u.href : href;
    } catch {
      return href;
    }
  };

  /** Junta uma URL encontrada (ou conta por que ficou de fora). Devolve a chave, se entrou. */
  const add = (href: string, base: string, source: FoundPage['sources'][number], title: string, depth: number): string | null => {
    const c = classifyUrl(upgrade(href, base), base, scope);
    if (!c.ok) {
      const k = `${c.reason}|${c.url}`;
      if (!excludedSeen.has(k)) {
        excludedSeen.add(k);
        excluded[c.reason]++;
        if (c.reason === 'danger' && dangerSamples.length < 8) dangerSamples.push(c.url);
      }
      return null;
    }
    const t = (title || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    const prev = pages.get(c.url);
    if (prev) {
      if (!prev.sources.includes(source)) prev.sources.push(source);
      prev.depth = Math.min(prev.depth, depth);
      // o <title> lido no rastreio vale mais que o texto de um link
      if (t && (source === 'crawl' || !prev.title)) prev.title = t;
      return c.url;
    }
    if (pages.size >= maxPages) {
      note('limite-de-paginas');
      return null;
    }
    pages.set(c.url, { url: c.url, visit: c.visit, title: t, sources: [source], depth });
    return c.url;
  };

  // 1. a página de partida e os links dela
  const startKey = add(opts.startUrl, opts.startUrl, 'page', opts.startTitle || '', 0);
  for (const l of opts.pageLinks) add(l.href, opts.startUrl, 'page', l.text, 1);
  progress('links');

  if (!opts.canFetch) {
    note('sem-permissao');
    progress('done');
    return finish();
  }

  // 2. robots.txt e sitemaps
  const origin = scope.origin;
  const rr = await deps.fetch(`${origin}/robots.txt`, { timeoutMs: 10000, maxBytes: 512 * 1024, accept: 'text/plain,*/*;q=0.5' });
  let robots: Robots;
  if (rr.ok && rr.body) {
    robots = parseRobots(decode(rr.body), `${origin}/robots.txt`);
  } else if (rr.status === 0 || rr.status === 429 || rr.status >= 500) {
    // RFC 9309, 2.3.1.4: robots.txt inacessível = não rastrear
    robots = ROBOTS_DISALLOW_ALL;
    note('robots-inacessivel');
  } else {
    robots = ROBOTS_ALLOW_ALL;
  }
  const queue: string[] = [];
  const enqueue = (s: string) => {
    let u: URL;
    try {
      u = new URL(upgrade(s, origin));
    } catch {
      return;
    }
    // sitemap em outro host: fora do site (e sem permissão para lê-lo)
    if (inScope(u, scope)) queue.push(u.href);
    else note(`sitemap-fora:${u.host}`);
  };
  for (const s of robots.sitemaps) enqueue(s);
  // começando em /news/, os sitemaps de /news/ vêm primeiro (sites grandes listam o
  // domínio inteiro e a lista bateria no limite antes de chegar ao que interessa)
  const startPath = new URL(opts.startUrl).pathname;
  const startDir = startPath.endsWith('/') ? startPath : startPath.replace(/[^/]*$/, '');
  const startSeg = startPath.split('/')[1] || '';
  const priority = (u: string) => {
    const p = new URL(u).pathname;
    if (startDir !== '/' && p.startsWith(startDir)) return 0;
    if (startSeg && p.toLowerCase().includes(startSeg.toLowerCase())) return 1;
    return 2;
  };
  const sortQueue = () => queue.sort((a, b) => priority(a) - priority(b));
  sortQueue();
  if (!queue.length) {
    // sem "Sitemap:" no robots.txt: os nomes mais comuns
    queue.push(`${origin}/sitemap.xml`, `${origin}/sitemap_index.xml`);
  }
  const visitedSitemaps = new Set<string>();
  while (queue.length && visitedSitemaps.size < maxSitemaps && !aborted()) {
    // lista cheia: não adianta baixar mais sitemaps
    if (pages.size >= maxPages) {
      note('limite-de-paginas');
      break;
    }
    const sm = queue.shift()!;
    if (visitedSitemaps.has(sm)) continue;
    visitedSitemaps.add(sm);
    const r = await deps.fetch(sm, { timeoutMs: 15000, maxBytes: 30 * 1024 * 1024, accept: XML_ACCEPT });
    if (r.ok && r.body) {
      const finalUrl = r.url || sm;
      // /sitemap.xml que redireciona para /sitemap_index.xml: não lê duas vezes
      const already = finalUrl !== sm && visitedSitemaps.has(finalUrl);
      visitedSitemaps.add(finalUrl);
      let bytes: Uint8Array | null = r.body;
      if (!already && isGzip(bytes)) {
        try {
          bytes = await gunzip(bytes);
        } catch {
          note(`sitemap-gz-invalido:${sm}`);
          bytes = null;
        }
      }
      if (!already && bytes) {
        const parsed = parseSitemap(decode(bytes), finalUrl);
        if (parsed.kind !== 'unknown') {
          sitemaps.push(sm);
          if (parsed.kind === 'index') {
            for (const child of parsed.locs) enqueue(child);
            sortQueue();
          }
          else for (const loc of parsed.locs) add(loc, finalUrl, 'sitemap', '', 1);
          progress('sitemap');
        }
      }
    }
    await deps.sleep(politeMs);
  }
  if (queue.length && visitedSitemaps.size >= maxSitemaps) note('limite-de-sitemaps');

  // 3. rastreio leve, nível por nível
  let level = [...pages.values()].filter((p) => p.depth === 1 && p.sources.includes('page')).map((p) => p.url);
  // nível em que o rastreio começa: 1 = lê as páginas dos links da página atual
  let d = 1;
  const fetched = new Set<string>();
  if (startKey) fetched.add(startKey);
  if (!level.length && startKey) {
    // a captura não trouxe links (ex.: menu feito de botões): lê o HTML da própria página
    level = [startKey];
    fetched.delete(startKey);
    d = 0;
  }
  let robotsBlocked = 0;
  for (; d < depthLimit && level.length && !aborted() && crawled < maxCrawl; d++) {
    const next: string[] = [];
    let i = 0;
    const worker = async () => {
      while (i < level.length && crawled < maxCrawl && !aborted()) {
        const key = level[i++];
        if (fetched.has(key)) continue;
        fetched.add(key);
        const page = pages.get(key);
        if (!page) continue;
        const target = new URL(page.visit);
        if (!robotsAllows(robots, target.pathname + target.search)) {
          robotsBlocked++;
          continue;
        }
        crawled++;
        const r = await deps.fetch(page.visit, { timeoutMs: 15000, maxBytes: 5 * 1024 * 1024, accept: HTML_ACCEPT });
        if (r.ok && r.body && /html/i.test(r.type || 'text/html')) {
          let finalUrl: URL | null;
          try {
            finalUrl = new URL(r.url || page.visit);
          } catch {
            finalUrl = null;
          }
          // redirecionou para fora do site: não lê os links de lá
          if (finalUrl && inScope(finalUrl, scope)) {
            const parsed = deps.parseHtml(decode(r.body), finalUrl.href);
            if (parsed.title) add(page.visit, page.visit, 'crawl', parsed.title, page.depth);
            let base = finalUrl.href;
            if (parsed.baseHref) {
              try {
                base = new URL(parsed.baseHref, finalUrl.href).href;
              } catch {
                // <base> inválido: usa a URL da página
              }
            }
            for (const l of parsed.links) {
              const k = add(l.href, base, 'crawl', l.text, page.depth + 1);
              if (k && !fetched.has(k)) next.push(k);
            }
          }
        }
        progress('crawl');
        await deps.sleep(politeMs);
      }
    };
    await Promise.all([worker(), worker()]);
    level = [...new Set(next)];
  }
  if (robotsBlocked) note(`robots-bloqueou:${robotsBlocked}`);
  if (crawled >= maxCrawl) note('limite-de-rastreio');
  if (aborted()) note('interrompida');
  progress('done');
  return finish();

  function finish(): DiscoveryResult {
    const list = [...pages.values()];
    list.sort((a, b) => (a.url === startKey ? -1 : b.url === startKey ? 1 : a.url.localeCompare(b.url)));
    return { pages: list, excluded, dangerSamples, sitemaps, crawled, notes };
  }
}
