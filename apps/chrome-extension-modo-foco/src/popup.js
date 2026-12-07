// Modo Foco: popup. Mostra e pede; quem decide é o service worker (background.js).
import * as C from './core.js';
import { t, locale, localizePage, listText, endText } from './i18n.js';

const $ = (id) => document.getElementById(id);
const RING_LENGTH = 2 * Math.PI * 52;
const SUMMARY_MAX_AGE = 12 * 60 * 60 * 1000;
let state = { sites: [], focus: null, lastFocus: null, history: [], revoked: [] };
let dialogMode = null; // { kind: 'start', minutes } | { kind: 'extend', minutes }
let dialogTimer = null;
let reloading = false;
let reloadAgain = false;
let hasShortcut = false;

const send = (message) => chrome.runtime.sendMessage(message);
const active = () => C.isActive(state.focus, Date.now());
const plural = (n, one, many, subs) => t(n === 1 ? one : many, subs);

// ─── Mensagens de erro ───

function errorText(code, { input = '', site = '' } = {}) {
  switch (code) {
    case 'empty': return t('errEmpty');
    case 'invalid': return t('errInvalid', [input]);
    case 'scheme': return t('errScheme');
    case 'ip': return t('errIp');
    case 'duplicate': return site && site !== input ? t('errCovered', [site]) : t('errDuplicate', [site || input]);
    case 'tooMany': return t('errTooMany', [String(C.MAX_SITES)]);
    case 'permission': return t('errPermission', [site || input]);
    case 'range': return t('errMinutesRange');
    case 'locked': return t('errLocked');
    case 'active': return t('errActive');
    case 'emptyList': return t('startNeedsSites');
    case 'tooLong': return t('errTooLong');
    case 'inactive': return t('errInactive');
    default: return t('errGeneric');
  }
}

function showError(id, text, inputId) {
  const el = $(id);
  el.textContent = text;
  el.hidden = !text;
  if (inputId) $(inputId).setAttribute('aria-invalid', text ? 'true' : 'false');
}

function announce(text) {
  $('status').textContent = '';
  setTimeout(() => { $('status').textContent = text; }, 50);
}

// ─── Estado ───

async function load() {
  if (reloading) {
    reloadAgain = true; // um pedido no meio de outro não se perde: roda de novo no fim
    return;
  }
  reloading = true;
  try {
    const res = await send({ type: 'getState' });
    if (res && res.ok) state = res.state;
  } finally {
    reloading = false;
  }
  render();
  if (reloadAgain) {
    reloadAgain = false;
    load();
  }
}

function render() {
  const now = Date.now();
  const isActive = active();
  $('focus-view').hidden = !isActive;
  $('extend-view').hidden = !isActive;
  $('start-view').hidden = isActive;

  renderStats(now);
  renderSummary(now, isActive);
  // durante o foco e com o resumo aberto, o rodapé fica só com os limites (popup até 600 px)
  $('shortcut').hidden = isActive || !hasShortcut || !$('summary').hidden;
  renderList(isActive);
  renderSuggestions();

  const noSites = state.sites.length === 0;
  $('btn-start').disabled = noSites;
  $('start-hint').hidden = !noSites;

  const revoked = (state.revoked || []).filter((site) => state.sites.includes(site));
  $('revoked').hidden = !isActive || !revoked.length;
  if (revoked.length) $('revoked').textContent = t('revokedWarning', [listText(revoked)]);

  if (isActive) {
    $('until').textContent = t('focusUntil', [endText(now, state.focus.endAt)]);
    $('started').textContent = t('startedAt', [C.formatClock(state.focus.startedAt, locale())]);
    const attempts = C.totalAttempts(state.focus);
    $('attempts').hidden = attempts === 0;
    $('attempts').textContent = plural(attempts, 'attemptsOne', 'attemptsMany', [String(attempts)]);
    for (const btn of document.querySelectorAll('[data-extend]')) {
      btn.disabled = !C.extendEnd(state.focus, now, Number(btn.dataset.extend)).ok;
    }
  } else {
    renderEndPreview();
  }
  tick();
}

function renderStats(now) {
  const today = C.dayStats(state.history, now);
  $('stats-today').hidden = today.count === 0;
  if (today.count) {
    $('stats-today').textContent = plural(today.count, 'statsTodayOne', 'statsTodayMany', [String(today.count), C.formatDuration(today.minutes)]);
  }
}

function renderSummary(now, isActive) {
  const last = state.lastFocus;
  const show = Boolean(!isActive && last && last.finishedAt && !last.dismissed && now - last.finishedAt < SUMMARY_MAX_AGE);
  $('summary').hidden = !show;
  if (!show) return;
  $('summary-line').textContent = t('summaryText', [C.formatDuration(C.sessionMinutes(last)), C.formatClock(last.endAt, locale())]);
  const attempts = C.totalAttempts(last);
  $('summary-attempts').textContent = attempts
    ? plural(attempts, 'summaryAttemptsOne', 'summaryAttemptsMany', [String(attempts)])
    : t('summaryAttemptsNone');
}

function renderList(isActive) {
  const list = $('site-list');
  list.textContent = '';
  list.classList.toggle('locked', isActive); // durante o foco: pílulas compactas
  for (const site of state.sites) {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = site;
    li.append(name);
    if (isActive) {
      const lock = document.createElement('span');
      lock.className = 'lock';
      lock.innerHTML = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
      const label = document.createElement('span');
      label.className = 'visually-hidden';
      label.textContent = t('lockedSiteLabel');
      lock.append(label);
      li.append(lock);
    } else {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'icon-btn remove';
      remove.innerHTML = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18"/></svg>';
      remove.setAttribute('aria-label', t('removeSiteLabel', [site]));
      remove.title = t('removeSiteLabel', [site]);
      remove.addEventListener('click', () => onRemove(site));
      li.append(remove);
    }
    list.append(li);
  }
  // a dica (URL completa, subdomínios) aparece enquanto a lista está vazia
  $('site-hint').hidden = state.sites.length > 0 || isActive;
}

function renderSuggestions() {
  const box = $('suggestion-chips');
  // durante o foco e com o resumo do último foco aberto, as sugestões saem para o
  // popup caber na tela (600 px); digitar o site continua valendo
  const items = active() || !$('summary').hidden ? [] : C.availableSuggestions(state.sites);
  $('suggestions').hidden = items.length === 0;
  box.textContent = '';
  for (const item of items) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.dataset.suggest = item.domain;
    chip.setAttribute('aria-label', t('suggestionAddLabel', [item.domain]));
    const plus = document.createElement('span');
    plus.className = 'plus';
    plus.setAttribute('aria-hidden', 'true');
    plus.textContent = '+';
    chip.append(plus, item.label);
    chip.addEventListener('click', () => addDomain(item.domain));
    box.append(chip);
  }
}

function renderEndPreview() {
  const minutes = C.validateMinutes($('minutes').value);
  if (!minutes.ok) {
    $('end-preview').textContent = '';
    return;
  }
  const now = Date.now();
  const endAt = C.computeEnd(now, minutes.minutes);
  const time = C.formatClock(endAt, locale());
  const key = C.isNextDay(now, endAt) ? 'endPreviewTomorrow' : 'endPreview';
  $('end-preview').textContent = t(key, [C.formatDuration(minutes.minutes), time]);
}

function tick() {
  if (!state.focus) return;
  const now = Date.now();
  const remaining = C.remainingMs(state.focus.endAt, now);
  $('timer').textContent = C.formatCountdown(remaining);
  const fraction = C.remainingFraction(state.focus, now);
  const ring = $('ring-progress');
  ring.style.strokeDasharray = `${RING_LENGTH}`;
  ring.style.strokeDashoffset = `${RING_LENGTH * (1 - fraction)}`;
  ring.style.opacity = fraction > 0 ? '1' : '0';
  if (remaining <= 0) setTimeout(load, 800); // o service worker encerra o foco
}

// ─── Sites ───

// Adiciona um domínio já normalizado. O pedido de permissão precisa sair já, dentro
// do clique. Se o popup fechar enquanto o Chrome pergunta, o service worker adiciona
// o site quando a permissão chegar.
function addDomain(domain) {
  showError('site-error', '', 'site-input');
  if (state.sites.includes(domain)) {
    showError('site-error', t('errDuplicate', [domain]), 'site-input');
    return;
  }
  const cover = C.coveredBy(domain, state.sites);
  if (cover) {
    showError('site-error', t('errCovered', [cover]), 'site-input');
    return;
  }
  send({ type: 'pendingSite', site: domain }).catch(() => {});
  chrome.permissions.request({ origins: [C.originPattern(domain)] })
    .then(async (granted) => {
      if (!granted) {
        showError('site-error', t('errPermission', [domain]), 'site-input');
        return;
      }
      const res = await send({ type: 'addSite', site: domain });
      if (!res || !res.ok) {
        showError('site-error', errorText(res && res.error, { input: domain, site: res && res.site }), 'site-input');
        return;
      }
      $('site-input').value = '';
      announce(t('statusAdded', [domain]));
      await load();
    })
    .catch(() => showError('site-error', t('errGeneric'), 'site-input'));
}

function onAddSubmit(event) {
  event.preventDefault();
  const input = $('site-input').value;
  const parsed = C.normalizeDomain(input);
  if (!parsed.ok) {
    showError('site-error', errorText(parsed.error, { input: input.trim() }), 'site-input');
    return;
  }
  addDomain(parsed.domain);
}

async function onRemove(site) {
  const res = await send({ type: 'removeSite', site });
  if (!res || !res.ok) showError('site-error', errorText(res && res.error), null);
  else announce(t('statusRemoved', [site]));
  await load();
  $('site-input').focus();
}

// ─── Duração ───

function syncChips() {
  const value = $('minutes').value.trim();
  for (const chip of document.querySelectorAll('[data-minutes]')) {
    chip.setAttribute('aria-pressed', String(chip.dataset.minutes === value));
  }
  renderEndPreview();
}

function onChip(event) {
  $('minutes').value = event.currentTarget.dataset.minutes;
  showError('minutes-error', '', 'minutes');
  syncChips();
}

// ─── Confirmação (iniciar e prolongar) ───

function confirmTexts() {
  const now = Date.now();
  if (dialogMode.kind === 'start') {
    const endAt = C.computeEnd(now, dialogMode.minutes);
    const key = state.sites.length === 1 ? 'confirmStartOne' : 'confirmStartMany';
    return {
      title: t('confirmStartTitle'),
      text: t(key, [listText(state.sites), endText(now, endAt)]),
      ok: t('confirmStart'),
    };
  }
  const r = C.extendEnd(state.focus, now, dialogMode.minutes);
  return {
    title: t('confirmExtendTitle'),
    text: t('confirmExtendText', [r.ok ? endText(now, r.endAt) : '']),
    ok: t('confirmExtend'),
  };
}

function openDialog(mode) {
  dialogMode = mode;
  const fill = () => {
    const texts = confirmTexts();
    $('confirm-title').textContent = texts.title;
    $('confirm-text').textContent = texts.text;
    $('confirm-ok').textContent = texts.ok;
  };
  fill();
  // o horário mostrado acompanha o relógio enquanto a pessoa decide
  dialogTimer = setInterval(fill, 5000);
  $('confirm').showModal();
  $('confirm-back').focus();
}

function closeDialog() {
  clearInterval(dialogTimer);
  dialogTimer = null;
  if ($('confirm').open) $('confirm').close();
}

function onStart() {
  showError('minutes-error', '', 'minutes');
  if (!state.sites.length) {
    $('start-hint').hidden = false;
    return;
  }
  const minutes = C.validateMinutes($('minutes').value);
  if (!minutes.ok) {
    showError('minutes-error', minutes.error === 'range' ? t('errMinutesRange') : t('errMinutesInvalid'), 'minutes');
    $('minutes').focus();
    return;
  }
  openDialog({ kind: 'start', minutes: minutes.minutes });
}

function onExtend(event) {
  showError('extend-error', '', null);
  openDialog({ kind: 'extend', minutes: Number(event.currentTarget.dataset.extend) });
}

function onConfirmOk() {
  const mode = dialogMode;
  closeDialog();
  if (!mode) return;
  if (mode.kind === 'extend') {
    send({ type: 'extend', minutes: mode.minutes }).then(async (res) => {
      if (!res || !res.ok) showError('extend-error', errorText(res && res.error), null);
      else announce(t('statusExtended', [endText(Date.now(), res.focus.endAt)]));
      await load();
    });
    return;
  }
  // Confere de novo o acesso a todos os sites, dentro do clique (sem pergunta se já
  // estiver concedido), e só então inicia.
  chrome.permissions.request({ origins: state.sites.map(C.originPattern) })
    .then(async (granted) => {
      if (!granted) {
        showError('minutes-error', t('errPermission', [listText(state.sites)]), null);
        return;
      }
      const res = await send({ type: 'start', minutes: mode.minutes });
      if (!res || !res.ok) {
        showError('minutes-error', errorText(res && res.error, { site: res && res.site }), null);
        await load();
        return;
      }
      await load();
      announce(t('statusStarted', [endText(Date.now(), res.focus.endAt)]));
      $('timer').focus();
    })
    .catch(() => showError('minutes-error', t('errGeneric'), null));
}

// ─── Atalho de teclado (o usuário pode trocar em chrome://extensions/shortcuts) ───

async function renderShortcut() {
  try {
    const commands = await chrome.commands.getAll();
    const open = commands.find((c) => c.name === '_execute_action');
    if (!open || !open.shortcut) return;
    const el = $('shortcut');
    el.textContent = '';
    const [before, after] = t('footerShortcut', ['{{K}}']).split('{{K}}');
    el.append(before);
    open.shortcut.split('+').forEach((key, i) => {
      if (i) el.append('+');
      const kbd = document.createElement('kbd');
      kbd.textContent = key;
      el.append(kbd);
    });
    el.append(after || '');
    hasShortcut = true;
    el.hidden = active() || !$('summary').hidden;
  } catch {
    // sem atalho: o rodapé só mostra os limites
  }
}

// ─── Início ───

document.addEventListener('DOMContentLoaded', async () => {
  localizePage();
  for (const chip of document.querySelectorAll('[data-minutes]')) {
    chip.textContent = t('presetMinutes', [chip.dataset.minutes]);
    chip.addEventListener('click', onChip);
  }
  for (const btn of document.querySelectorAll('[data-extend]')) {
    btn.textContent = t('extendButton', [btn.dataset.extend]);
    btn.setAttribute('aria-label', t('extendButtonLabel', [btn.dataset.extend]));
    btn.addEventListener('click', onExtend);
  }
  $('timer').tabIndex = -1;

  const { lastMinutes } = await chrome.storage.local.get({ lastMinutes: 25 });
  $('minutes').value = String(lastMinutes);
  syncChips();
  $('minutes').addEventListener('input', () => {
    showError('minutes-error', '', 'minutes');
    syncChips();
  });

  $('add-form').addEventListener('submit', onAddSubmit);
  $('site-input').addEventListener('input', () => showError('site-error', '', 'site-input'));
  $('btn-start').addEventListener('click', onStart);
  $('confirm-ok').addEventListener('click', onConfirmOk);
  $('confirm-back').addEventListener('click', closeDialog);
  $('confirm').addEventListener('close', () => {
    clearInterval(dialogTimer);
    dialogMode = null;
  });
  $('summary-close').addEventListener('click', async () => {
    await send({ type: 'dismissSummary' });
    await load();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.sites || changes.focus || changes.revoked || changes.lastFocus || changes.history)) load();
  });
  setInterval(tick, 1000);
  setInterval(() => { if (!active()) renderEndPreview(); }, 15000);

  renderShortcut();
  await load();
  $('site-input').focus();
});
