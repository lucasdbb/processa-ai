// URLs da descoberta: normalização, escopo (mesmo site) e filtros. Puro: roda na página
// da extensão e nos testes em Node.
//
// Normalizar = tirar o #âncora, os parâmetros de rastreio (utm_*, gclid, fbclid e
// parecidos) e a barra final, e ordenar os parâmetros. Duas URLs com a mesma forma
// normalizada são a mesma página.
//
// Filtros (nada disso é aberto nem buscado):
//   - esquemas que não são página: mailto:, tel:, javascript:, data:...;
//   - arquivos: pdf, zip, imagens, vídeos, documentos...;
//   - ações perigosas: sair, excluir, cancelar, descadastrar, adicionar ao carrinho e
//     links com token de ação (nonce, csrf). Um GET num link desses já faz a ação;
//   - outros sites (e subdomínios, se a opção estiver desligada).

import type { ExcludeReason } from '../shared/types';

/** Parâmetros de rastreio que não mudam a página. */
const TRACKING = /^(utm_[a-z0-9_-]*|gclid|fbclid|dclid|gbraid|wbraid|msclkid|yclid|igshid|mc_cid|mc_eid|_ga|_gl|_hsenc|_hsmi)$/i;

/** Extensões de arquivo que não são páginas. */
const FILE_EXT = new Set([
  'pdf', 'zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz',
  'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'rtf', 'csv', 'txt', 'epub', 'mobi',
  'xml', 'json', 'rss', 'atom',
  'jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'ico', 'bmp', 'tif', 'tiff', 'avif', 'heic',
  'mp3', 'mp4', 'm4a', 'm4v', 'mov', 'avi', 'wmv', 'webm', 'ogg', 'ogv', 'wav', 'flac', 'aac', 'mkv',
  'woff', 'woff2', 'ttf', 'otf', 'eot', 'css', 'js', 'mjs', 'map',
  'exe', 'msi', 'dmg', 'pkg', 'apk', 'ipa', 'deb', 'rpm', 'iso', 'img', 'bin', 'torrent',
]);

/**
 * Verbos de ação: um trecho do caminho que é ou começa com um deles ("sair",
 * "excluir-conta", "logout.php"), ou um parâmetro com esse nome ou valor, marca o link
 * como perigoso. Sem acento.
 */
const DANGER_WORDS = [
  'logout', 'logoff', 'signout', 'sair', 'deslogar', 'desconectar', 'disconnect',
  'delete', 'deletar', 'excluir', 'remove', 'remover', 'apagar', 'destroy', 'trash',
  'cancel', 'cancelar', 'unsubscribe', 'descadastrar', 'desinscrever', 'optout',
  'addtocart', 'emptycart', 'clearcart',
];
/**
 * Substantivos de ação: só valem como o trecho inteiro ("/cancelamento"); começando um
 * título ("/cancelamento-de-voo-direitos") é um texto comum.
 */
const DANGER_NOUNS = ['exclusao', 'cancelamento', 'descadastro'];
/** As mesmas, escritas com separador (log-out, sign_out, add-to-cart...). */
const DANGER_PHRASES = [
  ['log', 'out'], ['log', 'off'], ['sign', 'out'], ['opt', 'out'], ['add', 'to', 'cart'], ['add', 'cart'],
  ['empty', 'cart'], ['clear', 'cart'], ['remove', 'item'], ['add', 'to', 'wishlist'],
];
/** Parâmetros cujo valor diz a ação (?action=delete, ?acao=excluir, ?do=logout). */
const ACTION_PARAMS = /^(action|acao|do|op|operation|cmd|command|task|act|method|mode|modo|event|evento)$/i;
/** Parâmetros de token: links com eles costumam executar uma ação. */
const TOKEN_PARAMS = /^(_?wpnonce|nonce|csrf|csrf_?token|_token|authenticity_token|xsrf)$/i;

const SCHEMES = new Set(['http:', 'https:']);

export const stripAccents = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Palavras de um trecho (minúsculas, sem acento), separadas por qualquer coisa que não seja letra ou número. */
function words(s: string): string[] {
  return stripAccents(s.toLowerCase()).split(/[^a-z0-9]+/).filter(Boolean);
}

function startsWithPhrase(ws: string[]): boolean {
  if (!ws.length) return false;
  if (DANGER_WORDS.includes(ws[0])) return true;
  return DANGER_PHRASES.some((p) => p.every((w, i) => ws[i] === w));
}

/** Link com cara de ação perigosa (sair, excluir, cancelar, carrinho...). */
export function isDangerous(u: URL): boolean {
  for (const seg of u.pathname.split('/')) {
    if (!seg) continue;
    let s = seg;
    try {
      s = decodeURIComponent(seg);
    } catch {
      // trecho mal codificado: usa como está
    }
    // tira a extensão (logout.php, sair.aspx)
    s = s.replace(/\.[a-z0-9]{1,5}$/i, '');
    const ws = words(s);
    if (startsWithPhrase(ws) || (ws.length === 1 && DANGER_NOUNS.includes(ws[0]))) return true;
  }
  for (const [key, value] of u.searchParams) {
    if (TOKEN_PARAMS.test(key)) return true;
    const exact = (ws: string[]) => DANGER_WORDS.includes(ws.join('')) || DANGER_NOUNS.includes(ws.join(''));
    const k = words(key);
    if (k.length && (exact(k) || startsWithPhrase(k))) return true;
    // o valor só conta em parâmetros de ação: ?q=sair é uma busca, ?acao=sair é uma ação
    const v = words(value);
    if (ACTION_PARAMS.test(stripAccents(key)) && v.length && v.length <= 3 && (exact(v) || startsWithPhrase(v))) return true;
  }
  return false;
}

/** Extensão do último trecho do caminho, se houver. */
export function fileExtension(u: URL): string {
  const last = u.pathname.split('/').pop() || '';
  const m = /\.([a-z0-9]{1,6})$/i.exec(last);
  return m ? m[1].toLowerCase() : '';
}

/** Sem #, sem rastreio, com parâmetros ordenados e sem barra final. null se não for http(s). */
export function normalizeUrl(href: string, base?: string): string | null {
  let u: URL;
  try {
    u = new URL(href, base);
  } catch {
    return null;
  }
  if (!SCHEMES.has(u.protocol)) return null;
  u.hash = '';
  u.username = '';
  u.password = '';
  const params = [...u.searchParams].filter(([k]) => !TRACKING.test(k));
  params.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  u.search = params.length ? `?${new URLSearchParams(params).toString()}` : '';
  if (u.pathname.length > 1 && u.pathname.endsWith('/')) u.pathname = u.pathname.replace(/\/+$/, '') || '/';
  return u.href;
}

/** URL para abrir: a original, só sem # e sem rastreio (a barra final fica, o servidor pode precisar dela). */
export function visitUrl(href: string, base?: string): string | null {
  let u: URL;
  try {
    u = new URL(href, base);
  } catch {
    return null;
  }
  if (!SCHEMES.has(u.protocol)) return null;
  u.hash = '';
  const params = [...u.searchParams].filter(([k]) => !TRACKING.test(k));
  u.search = params.length ? `?${new URLSearchParams(params).toString()}` : '';
  return u.href;
}

/** O "site": a origem de partida e, se pedido, os subdomínios do mesmo domínio. */
export interface Scope {
  origin: string;
  protocol: string;
  host: string;
  /** Domínio base para subdomínios (o host sem "www."), ou '' se a opção está desligada. */
  base: string;
}

export function makeScope(startUrl: string, subdomains: boolean): Scope {
  const u = new URL(startUrl);
  const host = u.host.toLowerCase();
  // sem lista de sufixos públicos: o domínio base é o host sem o "www." do começo
  const base = subdomains ? u.hostname.toLowerCase().replace(/^www\./, '') : '';
  return { origin: u.origin, protocol: u.protocol, host, base };
}

/** A URL é do site? Mesma origem; com subdomínios, mesmo esquema e host igual ao domínio base ou terminado nele. */
export function inScope(u: URL, scope: Scope): boolean {
  if (u.origin === scope.origin) return true;
  if (!scope.base || u.protocol !== scope.protocol) return false;
  const h = u.hostname.toLowerCase();
  return h === scope.base || h.endsWith(`.${scope.base}`);
}

export type Classified = { ok: true; url: string; visit: string } | { ok: false; reason: ExcludeReason; url: string };

/** Normaliza e decide se a URL entra na lista ou por que fica de fora. */
export function classifyUrl(href: string, base: string, scope: Scope): Classified {
  const raw = (href || '').trim();
  if (!raw) return { ok: false, reason: 'invalid', url: '' };
  let u: URL;
  try {
    u = new URL(raw, base);
  } catch {
    return { ok: false, reason: 'invalid', url: raw.slice(0, 200) };
  }
  if (!SCHEMES.has(u.protocol)) return { ok: false, reason: 'scheme', url: `${u.protocol}` };
  const url = normalizeUrl(u.href)!;
  const visit = visitUrl(u.href)!;
  if (!inScope(u, scope)) return { ok: false, reason: 'external', url };
  if (FILE_EXT.has(fileExtension(u))) return { ok: false, reason: 'file', url };
  if (isDangerous(u)) return { ok: false, reason: 'danger', url };
  return { ok: true, url, visit };
}

/** Padrões de permissão de host para o site (origem, ou o domínio e os subdomínios). */
export function permissionOrigins(scope: Scope): string[] {
  const scheme = scope.protocol.replace(':', '');
  // sem porta: o padrão vale para todas as portas do host (developer.chrome.com, "Match patterns")
  if (!scope.base) return [`${scheme}://${new URL(scope.origin).hostname}/*`];
  // *.base cobre os subdomínios; base, o domínio em si
  return [`${scheme}://${scope.base}/*`, `${scheme}://*.${scope.base}/*`];
}
