// Textos da interface (chrome.i18n, _locales/pt_BR e _locales/en) e formatos de data e
// número no idioma do navegador.

import type { Locale } from './types';

/** Texto traduzido. Os marcadores $NAME$ etc. recebem `subs` na ordem do messages.json. */
export function t(key: string, subs?: Array<string | number> | string | number): string {
  const list = subs === undefined ? undefined : (Array.isArray(subs) ? subs : [subs]).map(String);
  const msg = chrome.i18n.getMessage(key, list);
  return msg || key;
}

/** Texto com contagem: usa a forma no singular (chave + "One") quando n = 1. */
export function tn(key: string, n: number, subs?: Array<string | number>): string {
  const one = `${key}One`;
  const k = n === 1 && chrome.i18n.getMessage(one) ? one : key;
  return t(k, subs ?? [n]);
}

export function locale(): Locale {
  return chrome.i18n.getUILanguage().toLowerCase().startsWith('pt') ? 'pt-BR' : 'en';
}

export function formatDateTime(ms: number): string {
  return new Intl.DateTimeFormat(locale(), { dateStyle: 'short', timeStyle: 'short' }).format(new Date(ms));
}

export function formatNumber(n: number): string {
  return new Intl.NumberFormat(locale()).format(n);
}

export function formatBytes(n: number): string {
  const units = ['B', 'KB', 'MB', 'GB'];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${new Intl.NumberFormat(locale(), { maximumFractionDigits: v < 10 && i > 0 ? 1 : 0 }).format(v)} ${units[i]}`;
}

/** Duração aproximada: "40 s", "3 min", "1 h 20 min". */
export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return t('durSeconds', s);
  const m = Math.round(s / 60);
  if (m < 60) return t('durMinutes', m);
  return t('durHours', [Math.floor(m / 60), m % 60]);
}

/** Aplica os textos nos elementos com data-i18n, data-i18n-title, data-i18n-aria e data-i18n-placeholder. */
export function applyI18n(root: ParentNode = document): void {
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n]')) el.textContent = t(el.dataset.i18n!);
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle!);
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n-aria]')) el.setAttribute('aria-label', t(el.dataset.i18nAria!));
  for (const el of root.querySelectorAll<HTMLInputElement>('[data-i18n-placeholder]')) el.placeholder = t(el.dataset.i18nPlaceholder!);
}
