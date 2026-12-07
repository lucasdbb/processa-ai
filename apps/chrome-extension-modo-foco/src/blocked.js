// Modo Foco: página de bloqueio. Para onde o Chrome redireciona os sites da lista
// durante o foco. Mostra o anel com a contagem regressiva e o horário de término,
// registra a tentativa e, quando o foco acaba, mostra "Foco concluído" e o link de
// volta para o site.
import * as C from './core.js';
import { t, localizePage, locale } from './i18n.js';

const $ = (id) => document.getElementById(id);
const RING_LENGTH = 2 * Math.PI * 52;
const TIPS = ['blockedTip1', 'blockedTip2', 'blockedTip3', 'blockedTip4', 'blockedTip5', 'blockedTip6'];
const params = new URLSearchParams(location.search);
const parsed = C.normalizeDomain(params.get('site') || '');
const site = parsed.ok ? parsed.domain : '';

let focus = null;
let lastPoke = 0;

function show(view) {
  for (const id of ['active-view', 'ending-view', 'done-view']) $(id).hidden = id !== view;
}

function renderHeading() {
  const heading = $('blocked-heading');
  heading.textContent = '';
  if (!site) {
    heading.textContent = t('blockedHeadingGeneric');
    return;
  }
  // "instagram.com está bloqueado", com o site em destaque
  const [before, after] = t('blockedHeading', ['{{S}}']).split('{{S}}');
  const strong = document.createElement('span');
  strong.className = 'site';
  strong.textContent = site;
  heading.append(before, strong, after || '');
}

function renderAttempts() {
  const count = site && focus && focus.attempts ? focus.attempts[site] || 0 : 0;
  $('attempts').hidden = count < 2;
  if (count >= 2) $('attempts').textContent = t('blockedAttempts', [site, String(count)]);
}

function render() {
  const now = Date.now();
  if (C.isActive(focus, now)) {
    show('active-view');
    const countdown = C.formatCountdown(C.remainingMs(focus.endAt, now));
    $('timer').textContent = countdown;
    const time = C.formatClock(focus.endAt, locale());
    $('until').textContent = C.isNextDay(now, focus.endAt) ? t('blockedUntilTomorrow', [time]) : t('blockedUntil', [time]);
    const ring = $('ring-progress');
    const fraction = C.remainingFraction(focus, now);
    ring.style.strokeDasharray = `${RING_LENGTH}`;
    ring.style.strokeDashoffset = `${RING_LENGTH * (1 - fraction)}`;
    ring.style.opacity = fraction > 0 ? '1' : '0';
    document.title = t('blockedTabTitle', [countdown]);
    renderAttempts();
    return;
  }
  if (focus) {
    // o horário passou, mas o service worker ainda não encerrou: pede que encerre
    show('ending-view');
    document.title = t('endingText');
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

// Conta como tentativa só uma navegação nova até aqui: não quando a própria extensão
// trouxe a aba (from=start), nem ao recarregar ou voltar para esta página.
async function registerAttempt() {
  const nav = performance.getEntriesByType('navigation')[0];
  if (!site || params.get('from') === 'start' || (nav && nav.type !== 'navigate')) return;
  try {
    await chrome.runtime.sendMessage({ type: 'attempt', site });
  } catch {
    // sem resposta do service worker: a contagem é só informativa
  }
}

async function load() {
  const stored = await chrome.storage.local.get({ focus: null });
  focus = stored.focus;
  render();
}

document.addEventListener('DOMContentLoaded', async () => {
  localizePage();
  document.title = t('blockedPageTitle');
  renderHeading();
  $('tip').textContent = t(TIPS[Math.floor(Math.random() * TIPS.length)]);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.focus) {
      focus = changes.focus.newValue || null;
      render();
    }
  });
  setInterval(render, 1000);
  await load();
  registerAttempt();
});
