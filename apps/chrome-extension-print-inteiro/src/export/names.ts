// Nomes dos arquivos exportados. Puro, testado em Node.
//
//   página no ZIP:   03-blog-post-x.png    (número + caminho da página)
//   página alta:     03-blog-post-x-parte-1-de-3.png  (en: -part-1-of-3)
//   página inicial:  01-exemplo-com-br.png (a raiz vira o nome do site)
//   pacote:          exemplo.com.br_2026-12-07_15-30.zip
//
// Só letras sem acento, números e hífen: funciona em Windows, macOS, Linux e dentro de
// qualquer ZIP. O número na frente deixa cada nome único e mantém a ordem do lote.

import type { Locale } from '../shared/types';
import { stripAccents } from '../discovery/url';

/** Texto → trecho de nome de arquivo ("Promoções de Natal!" → "promocoes-de-natal"). */
export function slugify(s: string, max = 60): string {
  const out = stripAccents(String(s || ''))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (out.length <= max) return out;
  // corta numa fronteira de palavra, se der
  const cut = out.slice(0, max);
  const at = cut.lastIndexOf('-');
  return (at > max * 0.6 ? cut.slice(0, at) : cut).replace(/-+$/g, '');
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/**
 * Trecho do nome que vem da URL: caminho e busca. A raiz vira o host. Páginas de outro
 * host (subdomínios) levam o host na frente.
 */
export function pageSlug(url: string, startHost: string, max = 70): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return slugify(url, max) || 'pagina';
  }
  const path = u.pathname
    .split('/')
    .filter(Boolean)
    .map((s) => safeDecode(s).replace(/\.(html?|php|aspx?|jsp)$/i, ''))
    .join(' ');
  const query = [...u.searchParams].map(([k, v]) => `${k} ${v}`).join(' ');
  const hostPart = u.host !== startHost ? u.hostname : '';
  let slug = slugify([hostPart, path, query].filter(Boolean).join(' '), max);
  if (!slug) slug = slugify(u.hostname, max);
  return slug || 'pagina';
}

/** Número com zeros à esquerda: 2 dígitos até 99 páginas, 3 até 999. */
export function padNumber(n: number, total: number): string {
  const width = Math.max(2, String(Math.max(1, total)).length);
  return String(n).padStart(width, '0');
}

/** Base do nome de uma página do lote (sem parte e sem extensão). */
export function itemBaseName(n: number, total: number, url: string, startHost: string): string {
  return `${padNumber(n, total)}-${pageSlug(url, startHost)}`;
}

/** Sufixo de parte, só quando a página foi dividida. */
export function partSuffix(index: number, count: number, locale: Locale): string {
  if (count <= 1) return '';
  return locale === 'en' ? `-part-${index + 1}-of-${count}` : `-parte-${index + 1}-de-${count}`;
}

export function partFileName(base: string, index: number, count: number, ext: string, locale: Locale): string {
  return `${base}${partSuffix(index, count, locale)}.${ext}`;
}

/** Data e hora locais para nomes: 2026-12-07_15-30. */
export function stamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}`;
}

/** Host seguro para nome de arquivo (pontos ficam; o resto vira hífen). */
export function hostForName(host: string): string {
  return (
    stripAccents(host)
      .toLowerCase()
      .replace(/[^a-z0-9.-]+/g, '-')
      .replace(/^[.-]+|[.-]+$/g, '') || 'site'
  );
}

/** Nome do pacote (zip/pdf): exemplo.com.br_2026-12-07_15-30[-2].zip */
export function archiveName(host: string, d: Date, ext: string, volume = 0): string {
  return `${hostForName(host)}_${stamp(d)}${volume > 0 ? `-${volume}` : ''}.${ext}`;
}

/** Nome de uma captura avulsa: exemplo.com.br_blog-post-x_2026-12-07_15-30.png */
export function singleName(url: string, d: Date, ext: string): string {
  let host = 'site';
  try {
    host = new URL(url).host;
  } catch {
    // mantém "site"
  }
  const slug = pageSlug(url, host, 50);
  const root = slugify(host.split(':')[0], 70);
  return `${hostForName(host)}${slug && slug !== root ? `_${slug}` : ''}_${stamp(d)}.${ext}`;
}
