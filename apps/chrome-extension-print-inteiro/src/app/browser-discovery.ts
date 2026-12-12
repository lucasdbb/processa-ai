// Dependências reais da descoberta (discover.ts), na página da extensão:
//   - fetch com prazo, tamanho máximo e SEM cookies (credentials: 'omit'): a busca de
//     subpáginas nunca age como o usuário logado, então nada do que ela abre pode mexer
//     na conta dele;
//   - DOMParser para ler títulos e links (não executa scripts; nada vai para a tela como HTML).

import type { DiscoverDeps, Fetched, ParsedHtml } from '../discovery/discover';
import { sleep } from '../shared/util';

async function fetchLimited(url: string, o: { timeoutMs: number; maxBytes: number; accept: string }): Promise<Fetched> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), o.timeoutMs);
  try {
    const r = await fetch(url, { method: 'GET', credentials: 'omit', redirect: 'follow', cache: 'no-cache', signal: ctrl.signal, headers: { Accept: o.accept } });
    const type = r.headers.get('content-type') || '';
    if (!r.body) return { ok: r.ok, status: r.status, url: r.url || url, type, body: new Uint8Array() };
    const reader = r.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.length;
      // grande demais: fica com o começo (dá para ler links e <loc> do que chegou)
      if (total >= o.maxBytes) {
        await reader.cancel().catch(() => undefined);
        break;
      }
    }
    const body = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) {
      body.set(c, off);
      off += c.length;
    }
    return { ok: r.ok, status: r.status, url: r.url || url, type, body };
  } catch {
    return { ok: false, status: 0, url, type: '', body: null };
  } finally {
    clearTimeout(timer);
  }
}

function parseHtml(html: string): ParsedHtml {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const links: ParsedHtml['links'] = [];
  for (const a of Array.from(doc.querySelectorAll('a[href], area[href]'))) {
    const href = a.getAttribute('href') || '';
    const text = (a.textContent || a.getAttribute('aria-label') || a.getAttribute('title') || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    links.push({ href, text });
    if (links.length >= 5000) break;
  }
  return { title: (doc.title || '').trim(), links, baseHref: doc.querySelector('base[href]')?.getAttribute('href') || undefined };
}

export const browserDeps: DiscoverDeps = { fetch: fetchLimited, parseHtml, sleep };
