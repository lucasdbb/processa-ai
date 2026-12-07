// Modo Foco: textos da interface (chrome.i18n) e formatação no idioma do Chrome.
import { formatClock, isNextDay } from './core.js';

export const locale = () => chrome.i18n.getUILanguage();

export function t(key, subs) {
  return chrome.i18n.getMessage(key, subs) || key;
}

// data-i18n="chave" troca o texto; data-i18n-attr="aria-label:chave;placeholder:chave2"
// troca atributos.
export function localizePage(root = document) {
  document.documentElement.lang = locale();
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll('[data-i18n-attr]')) {
    for (const pair of el.dataset.i18nAttr.split(';')) {
      const [attr, key] = pair.split(':');
      if (attr && key) el.setAttribute(attr.trim(), t(key.trim()));
    }
  }
}

// "instagram.com, youtube.com e web.whatsapp.com"
export function listText(items) {
  try {
    return new Intl.ListFormat(locale(), { style: 'long', type: 'conjunction' }).format(items);
  } catch {
    return items.join(', ');
  }
}

// "14:30" ou "amanhã às 01:10"
export function endText(now, endAt) {
  const time = formatClock(endAt, locale());
  return isNextDay(now, endAt) ? t('timeTomorrow', [time]) : time;
}
