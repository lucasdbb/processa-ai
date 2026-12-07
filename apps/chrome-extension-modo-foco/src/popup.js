// Modo Foco: popup. Mostra e pede; quem decide é o service worker (background.js).
import * as C from './core.js';
import { t, localizePage, listText, endText } from './i18n.js';

const $ = (id) => document.getElementById(id);
let state = { sites: [], focus: null, revoked: [] };
let dialogMode = null; // { kind: 'start', minutes } | { kind: 'extend', minutes }
let dialogTimer = null;
let reloading = false;

const send = (message) => chrome.runtime.sendMessage(message);
const active = () => C.isActive(state.focus, Date.now());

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

let reloadAgain = false;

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
  const isActive = active();
  $('focus-view').hidden = !isActive;
  $('extend-view').hidden = !isActive;
  $('start-view').hidden = isActive;

  const list = $('site-list');
  list.textContent = '';
  for (const site of state.sites) {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = site;
    li.append(name);
    if (isActive) {
      const lock = document.createElement('span');
      lock.className = 'lock';
      lock.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5Zm-3 8V7a3 3 0 1 1 6 0v3H9Z"/></svg>';
      const label = document.createElement('span');
      label.className = 'visually-hidden';
      label.textContent = t('lockedSiteLabel');
      lock.append(label);
      li.append(lock);
    } else {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'remove';
      remove.textContent = '×';
      remove.setAttribute('aria-label', t('removeSiteLabel', [site]));
      remove.addEventListener('click', () => onRemove(site));
      li.append(remove);
    }
    list.append(li);
  }
  $('empty').hidden = state.sites.length > 0;

  const noSites = state.sites.length === 0;
  $('btn-start').disabled = noSites;
  $('start-hint').hidden = !noSites;

  const revoked = (state.revoked || []).filter((site) => state.sites.includes(site));
  $('revoked').hidden = !isActive || !revoked.length;
  if (revoked.length) $('revoked').textContent = t('revokedWarning', [listText(revoked)]);

  if (isActive) {
    const now = Date.now();
    $('until').textContent = t('focusUntil', [endText(now, state.focus.endAt)]);
    for (const btn of document.querySelectorAll('[data-extend]')) {
      btn.disabled = !C.extendEnd(state.focus, now, Number(btn.dataset.extend)).ok;
    }
  }
  tick();
}

function tick() {
  if (!state.focus) return;
  const remaining = C.remainingMs(state.focus.endAt, Date.now());
  $('timer').textContent = C.formatCountdown(remaining);
  if (remaining <= 0) setTimeout(load, 800); // o service worker encerra o foco
}

// ─── Sites ───

function onAddSubmit(event) {
  event.preventDefault();
  showError('site-error', '', 'site-input');
  const input = $('site-input').value;
  const parsed = C.normalizeDomain(input);
  if (!parsed.ok) {
    showError('site-error', errorText(parsed.error, { input: input.trim() }), 'site-input');
    return;
  }
  const domain = parsed.domain;
  if (state.sites.includes(domain)) {
    showError('site-error', t('errDuplicate', [domain]), 'site-input');
    return;
  }
  const cover = C.coveredBy(domain, state.sites);
  if (cover) {
    showError('site-error', t('errCovered', [cover]), 'site-input');
    return;
  }
  // O pedido de permissão precisa sair já, dentro do clique. Se o popup fechar
  // enquanto o Chrome pergunta, o service worker adiciona o site quando a permissão chegar.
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

async function onRemove(site) {
  const res = await send({ type: 'removeSite', site });
  if (!res || !res.ok) {
    showError('site-error', errorText(res && res.error), null);
  } else {
    announce(t('statusRemoved', [site]));
  }
  await load();
  $('site-input').focus();
}

// ─── Duração ───

function syncChips() {
  const value = $('minutes').value.trim();
  for (const chip of document.querySelectorAll('[data-minutes]')) {
    chip.setAttribute('aria-pressed', String(chip.dataset.minutes === value));
  }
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

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.sites || changes.focus || changes.revoked)) load();
  });
  setInterval(tick, 1000);

  await load();
  $('site-input').focus();
});
