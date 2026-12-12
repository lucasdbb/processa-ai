// conversa.html: leitura offline com visual de chat, no design system da A Nova
// Advocacia. Todo texto da conversa é escapado; a política de segurança (CSP) do
// arquivo proíbe scripts, então nem um texto malicioso vira código.

import type { ChatKind, Locale } from '../shared/types';
import { formatDate, formatDateTime, formatTime, type Labels, mediaStatusText } from './labels';
import type { Message } from './timeline';

export interface ChatHeader {
  title: string;
  kind: ChatKind;
  phone: string;
  exportedAt: Date;
  from: string | null;
  to: string | null;
  incomplete: boolean;
  total: number;
}

export function escapeHtml(text: string): string {
  return String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

/** Caminho relativo seguro para atributos src/href (cada parte codificada). */
export function relPath(path: string): string {
  return path.split('/').map((part) => encodeURIComponent(part)).join('/');
}

// Cores de autor nos grupos: todas com contraste AA sobre o balão escuro.
const AUTHOR_COLORS = ['#00F0FF', '#A5B4FC', '#6EE7B7', '#FCD34D', '#F9A8D4', '#93C5FD', '#FDBA74', '#C4B5FD'];

function authorColor(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return AUTHOR_COLORS[h % AUTHOR_COLORS.length];
}

const CSS = `
:root{color-scheme:dark;--bg:#050B11;--card:rgba(10,22,40,.72);--line:rgba(0,240,255,.14);--cyan:#00F0FF;--purple:#A5B4FC;--text:#F8FAFC;--muted:#94A3B8;--in:#0D1B2E;--out:#0B2A33}
*{box-sizing:border-box}
body{margin:0;background-color:var(--bg);background-image:radial-gradient(ellipse 70% 50% at 15% 0%,rgba(0,240,255,.07),transparent 60%),radial-gradient(ellipse 70% 50% at 90% 100%,rgba(99,102,241,.09),transparent 60%);background-attachment:fixed;color:var(--text);font:15px/1.5 Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
header.top{position:sticky;top:0;z-index:2;background:rgba(5,11,17,.92);backdrop-filter:blur(8px);border-bottom:1px solid var(--line);padding:14px 20px}
.over{margin:0 0 4px;font:300 11px/1 Sora,Inter,sans-serif;letter-spacing:.18em;text-transform:uppercase;color:var(--muted)}
h1{margin:0;font:600 20px/1.25 Sora,Inter,sans-serif;letter-spacing:-.01em}
.meta{margin:4px 0 0;color:var(--muted);font-size:13px}
.warn{margin:10px 0 0;padding:8px 12px;border-radius:10px;border:1px solid rgba(252,211,77,.45);color:#FCD34D;background:rgba(252,211,77,.08);font-size:13px}
main{max-width:860px;margin:0 auto;padding:16px 14px 40px}
.day{display:flex;justify-content:center;margin:18px 0 10px}
.day span{padding:4px 12px;border-radius:999px;background:var(--card);border:1px solid var(--line);color:var(--muted);font-size:12px}
.sys{text-align:center;margin:10px auto;max-width:80%;color:var(--muted);font-size:12.5px}
.row{display:flex;margin:4px 0}
.row.out{justify-content:flex-end}
.b{max-width:min(78%,620px);padding:7px 11px 6px;border-radius:14px;background:var(--in);border:1px solid rgba(148,163,184,.14)}
.out .b{background:var(--out);border-color:rgba(0,240,255,.28)}
.a{display:block;font-weight:600;font-size:13px;margin-bottom:2px}
.t{white-space:pre-wrap;overflow-wrap:anywhere}
.q{margin:2px 0 6px;padding:4px 8px;border-left:3px solid var(--purple);border-radius:6px;background:rgba(165,180,252,.08);color:var(--muted);font-size:13px;white-space:pre-wrap;overflow-wrap:anywhere}
.q b{color:var(--purple);font-weight:600}
.h{display:block;text-align:right;margin-top:2px;color:var(--muted);font-size:11px}
.del{font-style:italic;color:var(--muted)}
.m{margin:2px 0 4px}
.m img{display:block;max-width:100%;max-height:420px;border-radius:10px}
.m img.st{max-width:160px;background:transparent}
.m video{display:block;max-width:100%;max-height:420px;border-radius:10px;background:#000}
.m audio{display:block;width:280px;max-width:100%}
.file{display:inline-flex;align-items:center;gap:8px;padding:8px 10px;border-radius:10px;background:rgba(0,240,255,.06);border:1px solid var(--line);color:var(--cyan);text-decoration:none}
.miss{padding:8px 10px;border-radius:10px;border:1px dashed rgba(148,163,184,.4);color:var(--muted);font-size:13px}
a{color:var(--cyan)}
a:focus-visible{outline:2px solid var(--cyan);outline-offset:2px;border-radius:4px}
footer{max-width:860px;margin:0 auto;padding:0 14px 30px;color:var(--muted);font-size:12px;text-align:center}
@media print{header.top{position:static}body{background:#fff;color:#000}.b{border-color:#ccc}}
`;

export function kindLabel(kind: ChatKind, L: Labels): string {
  return kind === 'group' ? L.group : kind === 'individual' ? L.individual : L.unknownKind;
}

export function periodText(h: ChatHeader, L: Labels, locale: Locale): string {
  if (!h.from && !h.to) return L.periodAll;
  const f = (ymd: string) => {
    const [y, m, d] = ymd.split('-').map(Number);
    return formatDate(new Date(y, m - 1, d), locale);
  };
  return [h.from ? `${L.periodFrom} ${f(h.from)}` : '', h.to ? `${L.periodTo} ${f(h.to)}` : ''].filter(Boolean).join(' ');
}

function mediaBlock(m: Message, L: Labels): string {
  const media = m.media;
  if (!media) return '';
  if (media.status === 'saved' && media.file) {
    const src = relPath(media.file);
    const label = escapeHtml(L.types[m.type] || L.types.unknown);
    switch (m.type) {
      case 'image':
      case 'gif':
        if ((media.mime || '').startsWith('video/')) return `<div class="m"><video controls preload="metadata" src="${src}"></video></div>`;
        return `<div class="m"><a href="${src}"><img src="${src}" alt="${label}" loading="lazy"></a></div>`;
      case 'sticker':
        return `<div class="m"><img class="st" src="${src}" alt="${label}" loading="lazy"></div>`;
      case 'video':
        return `<div class="m"><video controls preload="metadata" src="${src}"></video></div>`;
      case 'audio':
      case 'voice':
        return `<div class="m"><audio controls preload="none" src="${src}"></audio></div>`;
      default:
        return `<div class="m"><a class="file" href="${src}">${escapeHtml(media.name || L.openFile)}</a></div>`;
    }
  }
  const what = escapeHtml(L.types[m.type] || L.types.unknown);
  const name = media.name ? ` <b>${escapeHtml(media.name)}</b>` : '';
  return `<div class="m miss">${what}${name}: ${escapeHtml(mediaStatusText(L, media))}</div>`;
}

/** Gera o HTML em pedaços, para conversas grandes não virarem uma string gigante. */
export function* renderChatHtml(h: ChatHeader, messages: Message[], L: Labels, locale: Locale): Generator<string> {
  const sub = [kindLabel(h.kind, L), h.phone ? `+${h.phone}` : ''].filter(Boolean).join(' · ');
  yield `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none'; frame-src 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(h.title)}</title>
<style>${CSS}</style>
</head>
<body>
<header class="top">
<p class="over">${escapeHtml(L.appName)}</p>
<h1>${escapeHtml(h.title)}</h1>
<p class="meta">${escapeHtml(sub)}</p>
<p class="meta">${escapeHtml(L.exportedAt)} ${escapeHtml(formatDateTime(h.exportedAt, locale))} · ${escapeHtml(L.period)}: ${escapeHtml(periodText(h, L, locale))} · ${h.total} ${escapeHtml(L.messagesCount)}</p>
${h.incomplete ? `<p class="warn" role="note">${escapeHtml(L.incomplete)}</p>` : ''}
</header>
<main>
`;
  let lastDay = '';
  let buffer: string[] = [];
  for (const m of messages) {
    const day = m.date ? formatDate(m.date, locale) : '';
    if (day && day !== lastDay) {
      buffer.push(`<div class="day"><span>${escapeHtml(day)}</span></div>`);
      lastDay = day;
    }
    if (m.kind === 'system') {
      buffer.push(`<p class="sys">${escapeHtml(m.text)}</p>`);
    } else {
      const time = m.date ? formatTime(m.date, locale) : m.timeText || L.undated;
      const author = !m.fromMe && h.kind === 'group' && m.author
        ? `<span class="a" style="color:${authorColor(m.author)}">${escapeHtml(m.author)}</span>`
        : '';
      const quoted = m.quoted ? `<div class="q"><b>${escapeHtml(L.quoted)}</b>\n${escapeHtml(m.quoted)}</div>` : '';
      const body = m.type === 'deleted'
        ? `<div class="t del">${escapeHtml(L.deleted)}</div>`
        : `${mediaBlock(m, L)}${m.text ? `<div class="t">${escapeHtml(m.text)}</div>` : ''}`;
      buffer.push(`<div class="row ${m.fromMe ? 'out' : 'in'}"><div class="b">${author}${quoted}${body}<span class="h">${escapeHtml(time)}</span></div></div>`);
    }
    if (buffer.length >= 200) {
      yield buffer.join('\n') + '\n';
      buffer = [];
    }
  }
  if (buffer.length) yield buffer.join('\n') + '\n';
  yield `</main>
<footer>${escapeHtml(L.appName)} · ${escapeHtml(L.disclaimer)}</footer>
</body>
</html>
`;
}
