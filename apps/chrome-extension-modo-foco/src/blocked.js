// Modo Foco: página de bloqueio. Para onde o Chrome redireciona os sites da lista
// durante o foco. Mostra a contagem regressiva e o horário de término; quando o
// foco acaba, mostra "Foco concluído" e o link de volta para o site.
import * as C from './core.js';
import { t, localizePage, locale } from './i18n.js';

const $ = (id) => document.getElementById(id);
const param = new URLSearchParams(location.search).get('site') || '';
const parsed = C.normalizeDomain(param);
const site = parsed.ok ? parsed.domain : '';

let focus = null;
let lastPoke = 0;

function show(view) {
  for (const id of ['active-view', 'ending-view', 'done-view']) $(id).hidden = id !== view;
}

function render() {
  const now = Date.now();
  if (C.isActive(focus, now)) {
    show('active-view');
    $('timer').textContent = C.formatCountdown(C.remainingMs(focus.endAt, now));
    const time = C.formatClock(focus.endAt, locale());
    $('until').textContent = C.isNextDay(now, focus.endAt) ? t('blockedUntilTomorrow', [time]) : t('blockedUntil', [time]);
    return;
  }
  if (focus) {
    // o horário passou, mas o service worker ainda não encerrou: pede que encerre
    show('ending-view');
    if (now - lastPoke > 3000) {
      lastPoke = now;
      chrome.runtime.sendMessage({ type: 'getState' }).catch(() => {});
    }
    return;
  }
  show('done-view');
  document.title = t('doneHeading');
  const link = $('open-site');
  link.hidden = !site;
  if (site) {
    link.href = `https://${site}/`;
    link.textContent = t('doneOpenSite', [site]);
  }
}

async function load() {
  const stored = await chrome.storage.local.get({ focus: null });
  focus = stored.focus;
  render();
}

document.addEventListener('DOMContentLoaded', () => {
  localizePage();
  document.title = t('blockedPageTitle');
  $('blocked-heading').textContent = site ? t('blockedHeading', [site]) : t('blockedHeadingGeneric');
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.focus) {
      focus = changes.focus.newValue || null;
      render();
    }
  });
  setInterval(render, 1000);
  load();
});
