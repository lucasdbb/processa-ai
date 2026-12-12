// Modo Foco: service worker.
//
// É a única autoridade sobre o foco: o popup só pede, e cada pedido é validado
// aqui (durante o foco, remover site ou encurtar o tempo é recusado).
//
// Estado em chrome.storage.local:
//   sites      lista de domínios (ex.: "instagram.com")
//   focus      { startedAt, endAt, sites, minutes } ou null. endAt é o horário
//              ABSOLUTO de término; nada depende de contador em memória.
//              attempts: { site: n } conta as tentativas bloqueadas neste foco.
//   lastFocus  último foco concluído (resumo no popup e "concluído" na página de bloqueio)
//   history    focos concluídos (até 100), para a estatística do dia; fica só no navegador
//   revoked    sites do foco cujo acesso o usuário retirou em chrome://extensions
//
// Bloqueio: uma regra dinâmica do declarativeNetRequest por site, que redireciona a
// navegação principal (main_frame) para src/blocked.html. As regras dinâmicas
// persistem quando o Chrome fecha; a cada início do service worker, reconcile()
// confere o término e recria ou limpa regras e alarmes.
//
// Segunda barreira: o declarativeNetRequest pode não ver navegações respondidas pelo
// service worker do próprio site (o WhatsApp Web tem um) nem páginas restauradas do
// cache de voltar/avançar. Por isso, tabs.onUpdated também confere a URL das abas.

import * as C from './core.js';

const BLOCK_PAGE = '/src/blocked.html';
const ALARM_END = 'focus-end';
const ALARM_TICK = 'focus-tick';
const DEFAULTS = { sites: [], focus: null, lastFocus: null, history: [], revoked: [] };
const BADGE_BG = '#00F0FF'; // Electric Cyan (design system ANA)
const BADGE_TEXT = '#020408';

// Operações que leem e gravam o estado rodam uma por vez
let chain = Promise.resolve();
function serialized(task) {
  const run = chain.then(task, task);
  chain = run.catch(() => {});
  return run;
}

const getState = () => chrome.storage.local.get(DEFAULTS);
// from=start: aba redirecionada pela própria extensão (ao iniciar ou ao adicionar um
// site), que não conta como tentativa de abrir o site
const blockUrl = (site, from) => chrome.runtime.getURL(`${BLOCK_PAGE}?site=${encodeURIComponent(site)}${from ? `&from=${from}` : ''}`);
const msg = (key, subs) => chrome.i18n.getMessage(key, subs) || key;

// ─── Regras de bloqueio ───

const ruleDomain = (rule) => (rule.condition && rule.condition.requestDomains && rule.condition.requestDomains[0]) || '';

async function applyRules(sites) {
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const current = existing.slice().sort((a, b) => a.id - b.id).map(ruleDomain);
  if (current.length === sites.length && current.every((domain, i) => domain === sites[i])) return;
  const addRules = sites.map((domain, i) => ({
    id: i + 1,
    priority: 1,
    action: { type: 'redirect', redirect: { extensionPath: `${BLOCK_PAGE}?site=${encodeURIComponent(domain)}` } },
    condition: { requestDomains: [domain], resourceTypes: ['main_frame'] },
  }));
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: existing.map((rule) => rule.id),
    addRules,
  });
}

async function clearRules() {
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  if (existing.length) {
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: existing.map((rule) => rule.id) });
  }
}

// Abas já abertas nos sites bloqueados vão para a página de bloqueio. tab.url só vem
// preenchida para os sites com permissão de host, que são justamente os da lista.
async function redirectOpenTabs(sites, from = 'start') {
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({});
  } catch {
    return;
  }
  for (const tab of tabs) {
    const site = C.coveredBy(C.hostOf(tab.url || tab.pendingUrl || ''), sites);
    if (site) chrome.tabs.update(tab.id, { url: blockUrl(site, from) }).catch(() => {});
  }
}

// ─── Alarmes e ícone ───

async function scheduleAlarms(endAt) {
  await chrome.alarms.create(ALARM_END, { when: endAt });
  const tick = await chrome.alarms.get(ALARM_TICK);
  if (!tick) await chrome.alarms.create(ALARM_TICK, { periodInMinutes: 1 });
}

async function clearAlarms() {
  await chrome.alarms.clear(ALARM_END);
  await chrome.alarms.clear(ALARM_TICK);
}

async function updateBadge(focus, now = Date.now()) {
  const text = C.isActive(focus, now) ? C.badgeText(C.remainingMs(focus.endAt, now)) : '';
  await chrome.action.setBadgeText({ text });
  if (!text) return;
  await chrome.action.setBadgeBackgroundColor({ color: BADGE_BG });
  // texto escuro sobre o ciano (setBadgeTextColor existe desde o Chrome 110)
  if (chrome.action.setBadgeTextColor) await chrome.action.setBadgeTextColor({ color: BADGE_TEXT }).catch(() => {});
}

// ─── Ciclo do foco ───

async function finishFocus(state, now) {
  await clearRules();
  await clearAlarms();
  const lastFocus = { ...state.focus, finishedAt: now };
  const history = C.addToHistory(state.history, C.historyEntry(state.focus));
  await chrome.storage.local.set({ focus: null, lastFocus, history, revoked: [] });
  await updateBadge(null);
  notifyDone();
}

function notifyDone() {
  try {
    const pending = chrome.notifications.create('focus-done', {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon-128.png'),
      title: msg('notifyDoneTitle'),
      message: msg('notifyDoneMessage'),
      priority: 1,
    });
    if (pending && typeof pending.catch === 'function') pending.catch(() => {});
  } catch {
    // sem notificação: o foco termina do mesmo jeito
  }
}

// Coloca regras, alarmes e ícone de acordo com o horário de término gravado
async function reconcile() {
  const state = await getState();
  const now = Date.now();
  const action = C.reconcileAction(state.focus, now);
  if (action === 'apply') {
    await applyRules(state.focus.sites);
    await scheduleAlarms(state.focus.endAt);
    await updateBadge(state.focus, now);
  } else if (action === 'finish') {
    await finishFocus(state, now);
  } else {
    await clearRules();
    await clearAlarms();
    await updateBadge(null);
  }
  return getState();
}

// ─── Pedidos do popup e da página de bloqueio ───

async function hasPermission(domain) {
  try {
    return await chrome.permissions.contains({ origins: [C.originPattern(domain)] });
  } catch {
    return false;
  }
}

async function addSite(input) {
  const parsed = C.normalizeDomain(input);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const domain = parsed.domain;
  const state = await getState();
  const cover = C.coveredBy(domain, state.sites);
  if (cover) return { ok: false, error: 'duplicate', site: cover };
  if (state.sites.length >= C.MAX_SITES) return { ok: false, error: 'tooMany' };
  if (!(await hasPermission(domain))) return { ok: false, error: 'permission', site: domain };

  const now = Date.now();
  const sites = [...state.sites, domain];
  if (C.isActive(state.focus, now)) {
    const focus = { ...state.focus, sites: [...state.focus.sites, domain] };
    await chrome.storage.local.set({ sites, focus });
    await applyRules(focus.sites);
    await redirectOpenTabs([domain], 'start');
  } else {
    await chrome.storage.local.set({ sites });
  }
  return { ok: true, site: domain };
}

// O pedido de permissão pode fechar o popup antes da resposta. O site fica anotado
// (só nesta sessão do navegador) e é adicionado quando a permissão chegar.
async function rememberPending(input) {
  const parsed = C.normalizeDomain(input);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const { pending = [] } = await chrome.storage.session.get('pending');
  if (!pending.includes(parsed.domain)) await chrome.storage.session.set({ pending: [...pending, parsed.domain].slice(-20) });
  return { ok: true };
}

async function addPendingWithPermission() {
  const { pending = [] } = await chrome.storage.session.get('pending');
  if (!pending.length) return;
  const left = [];
  for (const site of pending) {
    if (await hasPermission(site)) await addSite(site);
    else left.push(site);
  }
  await chrome.storage.session.set({ pending: left });
}

async function removeSite(domain) {
  const state = await getState();
  const locked = C.siteChangeError(state.focus, Date.now(), 'remove');
  if (locked) return { ok: false, error: locked };
  if (!state.sites.includes(domain)) return { ok: true };
  const sites = state.sites.filter((site) => site !== domain);
  await chrome.storage.local.set({ sites });
  // devolve o acesso ao site, se nenhum outro item da lista depende dele
  const related = sites.some((site) => C.coveredBy(site, [domain]) || C.coveredBy(domain, [site]));
  if (!related) chrome.permissions.remove({ origins: [C.originPattern(domain)] }).catch(() => {});
  return { ok: true };
}

async function startFocus(minutesInput) {
  const minutes = C.validateMinutes(minutesInput);
  if (!minutes.ok) return { ok: false, error: minutes.error };
  const state = await getState();
  const now = Date.now();
  if (C.isActive(state.focus, now)) return { ok: false, error: 'active' };
  if (!state.sites.length) return { ok: false, error: 'emptyList' };
  for (const site of state.sites) {
    if (!(await hasPermission(site))) return { ok: false, error: 'permission', site };
  }
  const focus = { startedAt: now, endAt: C.computeEnd(now, minutes.minutes), sites: [...state.sites], minutes: minutes.minutes };
  await chrome.storage.local.set({ focus, lastMinutes: minutes.minutes, revoked: [] });
  await applyRules(focus.sites);
  await scheduleAlarms(focus.endAt);
  await updateBadge(focus, now);
  await redirectOpenTabs(focus.sites);
  return { ok: true, focus };
}

// A página de bloqueio avisa cada vez que alguém tenta abrir um site da lista.
// A mesma navegação pode chegar duas vezes (regra do Chrome e segunda barreira):
// uma segunda tentativa da mesma aba em menos de 2 s não conta.
const lastAttemptByTab = new Map();

async function recordAttempt(site, tabId) {
  const now = Date.now();
  if (tabId != null) {
    if (now - (lastAttemptByTab.get(tabId) || 0) < 2000) return { ok: true, repeated: true };
    lastAttemptByTab.set(tabId, now);
  }
  const state = await getState();
  const focus = C.recordAttempt(state.focus, String(site || ''), now);
  if (!focus) return { ok: false, error: 'inactive' };
  await chrome.storage.local.set({ focus });
  return { ok: true, count: focus.attempts[C.coveredBy(String(site), focus.sites)] };
}

// O resumo do último foco no popup some quando a pessoa fecha
async function dismissSummary() {
  const { lastFocus } = await getState();
  if (lastFocus) await chrome.storage.local.set({ lastFocus: { ...lastFocus, dismissed: true } });
  return { ok: true };
}

async function extendFocus(addMinutes) {
  const state = await getState();
  const r = C.extendEnd(state.focus, Date.now(), Number(addMinutes));
  if (!r.ok) return { ok: false, error: r.error };
  const focus = { ...state.focus, endAt: r.endAt };
  await chrome.storage.local.set({ focus });
  await scheduleAlarms(focus.endAt);
  await updateBadge(focus);
  return { ok: true, focus };
}

async function handle(message, sender) {
  switch (message && message.type) {
    case 'getState':
      return { ok: true, state: await reconcile(), now: Date.now() };
    case 'addSite':
      return addSite(message.site);
    case 'pendingSite':
      return rememberPending(message.site);
    case 'removeSite':
      return removeSite(String(message.site || ''));
    case 'start':
      return startFocus(message.minutes);
    case 'extend':
      return extendFocus(message.minutes);
    case 'attempt':
      return recordAttempt(message.site, sender && sender.tab ? sender.tab.id : null);
    case 'dismissSummary':
      return dismissSummary();
    default:
      // não existe pedido de cancelar, pausar ou encurtar o foco
      return { ok: false, error: 'unknown' };
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // só as páginas da própria extensão (popup e página de bloqueio)
  if (sender.id !== chrome.runtime.id || !String(sender.url || '').startsWith(chrome.runtime.getURL(''))) return undefined;
  serialized(() => handle(message, sender)).then(sendResponse, (err) =>
    sendResponse({ ok: false, error: 'internal', detail: String((err && err.message) || err) }));
  return true;
});

// ─── Eventos do navegador ───

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_END || alarm.name === ALARM_TICK) serialized(reconcile);
});

chrome.runtime.onStartup.addListener(() => serialized(reconcile));
chrome.runtime.onInstalled.addListener(() => serialized(reconcile));

// Segunda barreira: a aba chegou a um site bloqueado sem passar pela regra
// (página do service worker do site ou do cache de voltar/avançar)
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  const url = changeInfo.url || (changeInfo.status === 'loading' ? tab.url : '');
  const host = C.hostOf(url || '');
  if (!host) return;
  getState().then((state) => {
    if (!C.isActive(state.focus, Date.now())) return;
    const site = C.coveredBy(host, state.focus.sites);
    if (site) chrome.tabs.update(tabId, { url: blockUrl(site) }).catch(() => {});
  });
});

// Acesso a um site retirado em chrome://extensions durante o foco: o Chrome deixa de
// aplicar a regra a ele. Não há como impedir; o popup avisa.
chrome.permissions.onRemoved.addListener(() => {
  serialized(async () => {
    const state = await getState();
    if (!C.isActive(state.focus, Date.now())) return;
    const lost = [];
    for (const site of state.focus.sites) {
      if (!(await hasPermission(site))) lost.push(site);
    }
    await chrome.storage.local.set({ revoked: lost });
  });
});

chrome.permissions.onAdded.addListener(() => {
  serialized(async () => {
    await addPendingWithPermission();
    const state = await getState();
    if (!state.revoked.length) return;
    const still = [];
    for (const site of state.revoked) {
      if (!(await hasPermission(site))) still.push(site);
    }
    await chrome.storage.local.set({ revoked: still });
  });
});

// Cada vez que o service worker acorda (início do Chrome, alarme, mensagem)
serialized(reconcile);
