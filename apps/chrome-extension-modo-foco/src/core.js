// Modo Foco: lógica pura, sem APIs do Chrome.
// Usada pelo service worker, pelo popup e pela página de bloqueio, e testada em
// Node (tests/core.test.js). Todo horário é absoluto (milissegundos desde 1970,
// como Date.now()): nada depende de um contador em memória.

export const MIN_MINUTES = 1;
export const MAX_MINUTES = 12 * 60;
export const PRESET_MINUTES = [25, 50, 90];
export const EXTEND_MINUTES = [15, 30, 60];
export const MAX_SITES = 200;
const MINUTE = 60 * 1000;

// ─── Domínios ───

const IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/;
const LABEL_RE = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
const TLD_RE = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;

// Converte o que o usuário digitou no domínio a bloquear.
// Aceita URL completa ("https://www.instagram.com/explore"), tira o esquema, o
// "www." e o caminho, e converte domínios com acento para punycode, que é o formato
// que o declarativeNetRequest exige. Erros: empty, invalid, scheme, ip.
export function normalizeDomain(input) {
  const raw = String(input == null ? '' : input).trim();
  if (!raw) return { ok: false, error: 'empty' };
  if (/\s/.test(raw) || raw.includes('@')) return { ok: false, error: 'invalid' };

  let candidate = raw;
  const withScheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(raw);
  if (withScheme) {
    if (!/^https?$/i.test(withScheme[1])) return { ok: false, error: 'scheme' };
  } else if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(raw)) {
    // "chrome:extensions", "javascript:…", "mailto:…": não é endereço de site
    return { ok: false, error: 'scheme' };
  } else {
    candidate = `http://${raw}`;
  }

  let url;
  try {
    url = new URL(candidate);
  } catch {
    return { ok: false, error: 'invalid' };
  }
  let host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (host.startsWith('[') || IPV4_RE.test(host)) return { ok: false, error: 'ip' };
  if (host.startsWith('www.') && host.split('.').length > 2) host = host.slice(4);
  if (host.length > 253) return { ok: false, error: 'invalid' };

  const labels = host.split('.');
  if (labels.length < 2) return { ok: false, error: 'invalid' };
  if (!labels.every((label) => LABEL_RE.test(label))) return { ok: false, error: 'invalid' };
  if (!TLD_RE.test(labels[labels.length - 1])) return { ok: false, error: 'invalid' };
  return { ok: true, domain: host };
}

// O domínio (ou um domínio acima dele) já está na lista? Ex.: web.whatsapp.com é
// coberto por whatsapp.com. Devolve o item da lista que cobre, ou null.
export function coveredBy(host, sites) {
  const h = String(host || '').toLowerCase().replace(/\.$/, '');
  if (!h) return null;
  return (sites || []).find((site) => h === site || h.endsWith(`.${site}`)) || null;
}

// Padrão de permissão de host do domínio e de todos os subdomínios
export function originPattern(domain) {
  return `*://*.${domain}/*`;
}

export function hostOf(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.hostname.toLowerCase() : '';
  } catch {
    return '';
  }
}

// ─── Duração e horário de término ───

// Minutos inteiros de 1 a 720 (12 horas). Erros: invalid, range.
export function validateMinutes(value) {
  const text = String(value == null ? '' : value).trim();
  if (!/^\d+$/.test(text)) return { ok: false, error: 'invalid' };
  const minutes = Number(text);
  if (minutes < MIN_MINUTES || minutes > MAX_MINUTES) return { ok: false, error: 'range' };
  return { ok: true, minutes };
}

export function computeEnd(now, minutes) {
  return now + minutes * MINUTE;
}

export function remainingMs(endAt, now) {
  return Math.max(0, endAt - now);
}

// O foco vale até o instante endAt, exclusivo: em endAt ele já terminou.
export function isActive(focus, now) {
  return Boolean(focus && Number.isFinite(focus.endAt) && now < focus.endAt);
}

// Prolongar: o novo término é sempre maior que o atual (nunca encurta) e fica no
// máximo 12 horas à frente de agora. Erros: invalid, inactive, tooLong.
export function extendEnd(focus, now, addMinutes) {
  if (!Number.isInteger(addMinutes) || addMinutes < 1) return { ok: false, error: 'invalid' };
  if (!isActive(focus, now)) return { ok: false, error: 'inactive' };
  const endAt = focus.endAt + addMinutes * MINUTE;
  if (endAt - now > MAX_MINUTES * MINUTE) return { ok: false, error: 'tooLong' };
  return { ok: true, endAt };
}

// Durante o foco a lista só cresce. Devolve o erro de uma mudança proibida, ou null.
export function siteChangeError(focus, now, change) {
  if (!isActive(focus, now)) return null;
  return change === 'remove' ? 'locked' : null;
}

// Decisão ao iniciar o navegador ou acordar o service worker:
// apply = recriar regras e alarmes; finish = o término passou; idle = nada a fazer.
// Só compara o horário absoluto de término com o relógio atual: atrasar o relógio do
// computador nunca faz o foco terminar antes (ele dura mais, não menos).
export function reconcileAction(focus, now) {
  if (!focus) return 'idle';
  return isActive(focus, now) ? 'apply' : 'finish';
}

// ─── Exibição ───

const pad = (n) => String(n).padStart(2, '0');

// Contagem regressiva: "24:59" abaixo de 1 hora, "1:05:09" acima.
// Arredonda para cima, para não mostrar 0:00 com o foco ainda valendo.
export function formatCountdown(ms) {
  const total = Math.ceil(Math.max(0, ms) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

// Texto curto do ícone: "25m", "3h"
export function badgeText(ms) {
  if (ms <= 0) return '';
  const minutes = Math.ceil(ms / MINUTE);
  if (minutes < 100) return `${minutes}m`;
  return `${Math.round(minutes / 60)}h`;
}

// Duração legível: "25 min", "1 h 30 min", "2 h"
export function formatDuration(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

// Hora do relógio ("14:30") no idioma informado
export function formatClock(ts, locale) {
  return new Intl.DateTimeFormat(locale || undefined, { hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
}

// O término cai em outro dia do calendário (ex.: começa 22h, termina 1h)?
export function isNextDay(now, endAt) {
  const a = new Date(now);
  const b = new Date(endAt);
  return a.getFullYear() !== b.getFullYear() || a.getMonth() !== b.getMonth() || a.getDate() !== b.getDate();
}
