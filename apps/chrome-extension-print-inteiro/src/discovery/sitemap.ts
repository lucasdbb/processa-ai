// Sitemaps (protocolo https://www.sitemaps.org/protocol.html). Puro: sem DOM, para rodar
// também em Node nos testes. Um sitemap é XML simples: as URLs ficam em <loc>, dentro de
// <url> (lista de páginas) ou de <sitemap> (índice que aponta outros sitemaps). As linhas
// "Sitemap:" do robots.txt são lidas em robots.ts.

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeXmlText(s: string): string {
  const cdata = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(s);
  if (cdata) return cdata[1].trim();
  return s
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => ENTITIES[e])
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .trim();
}

export interface ParsedSitemap {
  kind: 'urlset' | 'index' | 'unknown';
  /** URLs de páginas (urlset) ou de outros sitemaps (índice). */
  locs: string[];
}

/** Lê um sitemap (lista de páginas ou índice). Prefixos de namespace são aceitos. */
export function parseSitemap(xml: string, sitemapUrl: string, max = 50000): ParsedSitemap {
  const text = String(xml || '');
  const kind: ParsedSitemap['kind'] = /<(?:\w+:)?sitemapindex[\s>]/i.test(text) ? 'index' : /<(?:\w+:)?urlset[\s>]/i.test(text) ? 'urlset' : 'unknown';
  const locs: string[] = [];
  const seen = new Set<string>();
  // <loc> dentro de <url> ou <sitemap>; também aceita <loc> solto (sitemaps malformados)
  const re = /<(?:\w+:)?loc\s*>([\s\S]*?)<\/(?:\w+:)?loc\s*>/gi;
  for (let m = re.exec(text); m && locs.length < max; m = re.exec(text)) {
    const raw = decodeXmlText(m[1]);
    if (!raw) continue;
    let abs: string;
    try {
      abs = new URL(raw, sitemapUrl).href;
    } catch {
      continue;
    }
    if (seen.has(abs)) continue;
    seen.add(abs);
    locs.push(abs);
  }
  return { kind, locs };
}

/** Bytes com a assinatura do gzip (1f 8b). */
export function isGzip(bytes: Uint8Array): boolean {
  return bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

/** Descompacta gzip com o DecompressionStream do navegador (também existe no Node 18+). */
export async function gunzip(bytes: Uint8Array, maxBytes = 50 * 1024 * 1024): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error('sitemap-grande-demais');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}
