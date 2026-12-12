// Árvore da lista de páginas: agrupa pelo primeiro trecho do caminho (/blog, /produtos...)
// e filtra pela busca. Puro, testado em Node.
//
// Regra dos grupos: um trecho vira grupo quando 2 ou mais páginas começam com ele; as
// páginas soltas ficam no grupo da raiz do site. Com subdomínios, cada host tem a sua
// raiz e os seus grupos (o host de partida vem primeiro).

import type { FoundPage } from '../shared/types';
import { stripAccents } from './url';
import { MAX_BATCH, WARN_BATCH } from '../shared/settings';

export interface TreeGroup {
  /** Identificador estável: "<host>|<trecho>" (trecho vazio = raiz). */
  key: string;
  /** Host, quando não é o de partida (com subdomínios). */
  host: string;
  /** Primeiro trecho do caminho, decodificado ("" = raiz). */
  segment: string;
  pages: FoundPage[];
}

function firstSegment(u: URL): string {
  const seg = u.pathname.split('/')[1] || '';
  try {
    return decodeURIComponent(seg);
  } catch {
    return seg;
  }
}

const collator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });

/** Caminho + busca, para ordenar e mostrar. */
export function displayPath(url: string): string {
  try {
    const u = new URL(url);
    let p = u.pathname;
    try {
      p = decodeURI(p);
    } catch {
      // mantém codificado
    }
    return p + u.search;
  } catch {
    return url;
  }
}

export function buildTree(pages: FoundPage[], startUrl: string): TreeGroup[] {
  const startHost = new URL(startUrl).host;
  const startKey = pages.find((p) => p.depth === 0)?.url;
  const info = pages.map((p) => {
    const u = new URL(p.url);
    const host = u.host === startHost ? '' : u.host;
    return { p, host, seg: firstSegment(u) };
  });
  const counts = new Map<string, number>();
  for (const x of info) if (x.seg) counts.set(`${x.host}|${x.seg}`, (counts.get(`${x.host}|${x.seg}`) || 0) + 1);
  const groups = new Map<string, TreeGroup>();
  for (const x of info) {
    const seg = x.seg && (counts.get(`${x.host}|${x.seg}`) || 0) >= 2 ? x.seg : '';
    const key = `${x.host}|${seg}`;
    let g = groups.get(key);
    if (!g) {
      g = { key, host: x.host, segment: seg, pages: [] };
      groups.set(key, g);
    }
    g.pages.push(x.p);
  }
  for (const g of groups.values()) {
    g.pages.sort((a, b) => (a.url === startKey ? -1 : b.url === startKey ? 1 : collator.compare(displayPath(a.url), displayPath(b.url))));
  }
  // o grupo da página de partida vem primeiro (quem começa em /blog/ quer ver o blog)
  const startGroup = startKey ? [...groups.values()].find((g) => g.pages.some((p) => p.url === startKey)) : undefined;
  return [...groups.values()].sort((a, b) => {
    if (a === startGroup || b === startGroup) return a === startGroup ? -1 : 1;
    if (a.host !== b.host) return a.host === '' ? -1 : b.host === '' ? 1 : collator.compare(a.host, b.host);
    if (a.segment === '' || b.segment === '') return a.segment === '' ? -1 : 1;
    return collator.compare(a.segment, b.segment);
  });
}

const fold = (s: string) => stripAccents(s.toLowerCase());

/** Filtra a árvore pela busca (título ou endereço, sem diferenciar acento e maiúscula). */
export function filterTree(tree: TreeGroup[], query: string): TreeGroup[] {
  const q = fold(query.trim());
  if (!q) return tree;
  const terms = q.split(/\s+/).filter(Boolean);
  const out: TreeGroup[] = [];
  for (const g of tree) {
    const pages = g.pages.filter((p) => {
      const hay = fold(`${p.title} ${displayPath(p.url)} ${p.url}`);
      return terms.every((t) => hay.includes(t));
    });
    if (pages.length) out.push({ ...g, pages });
  }
  return out;
}

/** Ordem do lote: a mesma da árvore (página de partida primeiro). */
export function treeOrder(tree: TreeGroup[]): FoundPage[] {
  return tree.flatMap((g) => g.pages);
}

/**
 * Seleção inicial: tudo, se couber no limite; senão, as mais próximas da página de
 * partida: menor profundidade; no empate, primeiro os links que a pessoa vê na página,
 * depois o mesmo caminho da página de partida e só então o que veio só do sitemap.
 */
export function defaultSelection(tree: TreeGroup[], limit: number, startUrl?: string): Set<string> {
  const all = treeOrder(tree);
  if (all.length <= limit) return new Set(all.map((p) => p.url));
  let startDir = '';
  try {
    const sp = startUrl ? new URL(startUrl).pathname : '/';
    startDir = sp.endsWith('/') ? sp : sp.replace(/[^/]*$/, '');
  } catch {
    startDir = '';
  }
  const rank = (p: FoundPage) => {
    const fromPage = p.sources.includes('page') || p.sources.includes('crawl') ? 0 : 1;
    let under = 1;
    try {
      const path = new URL(p.url).pathname;
      // /news/ casa com /news e /news/x, mas não com /newsletter
      under = startDir && startDir !== '/' && (path.startsWith(startDir) || `${path}/` === startDir) ? 0 : 1;
    } catch {
      under = 1;
    }
    return [p.depth, fromPage, under];
  };
  const ranked = all
    .map((p, i) => ({ p, i, r: rank(p) }))
    .sort((a, b) => a.r[0] - b.r[0] || a.r[1] - b.r[1] || a.r[2] - b.r[2] || a.i - b.i);
  return new Set(ranked.slice(0, limit).map((x) => x.p.url));
}

export type GroupState = 'all' | 'some' | 'none';

export function groupState(g: TreeGroup, selected: Set<string>): GroupState {
  let n = 0;
  for (const p of g.pages) if (selected.has(p.url)) n++;
  return n === 0 ? 'none' : n === g.pages.length ? 'all' : 'some';
}

export interface LimitCheck {
  count: number;
  limit: number;
  /** Passa do limite do lote: o botão de capturar fica bloqueado. */
  over: boolean;
  /** Mais de 100 páginas: avisa que vai demorar e ocupar espaço. */
  warn: boolean;
}

export function checkLimit(count: number, limit: number): LimitCheck {
  const l = Math.max(1, Math.min(MAX_BATCH, Math.round(limit) || 1));
  return { count, limit: l, over: count > l, warn: count > WARN_BATCH && count <= l };
}
