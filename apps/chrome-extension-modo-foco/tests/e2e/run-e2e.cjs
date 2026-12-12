// Teste de ponta a ponta do Modo Foco no Chromium real (Playwright), em pt-BR.
// Cobre os casos do roteiro manual (README) pela interface de verdade, inclusive
// fechar e reabrir o navegador no meio do foco e um foco de 1 minuto terminando
// sozinho. Leva cerca de 3 minutos, porque espera focos de 1 minuto acabarem.
//
// Diferença em relação à extensão publicada: o Chromium sem interface não deixa
// clicar no pedido de permissão. A cópia testada recebe a permissão de host já na
// instalação (host_permissions); o código chama chrome.permissions.request do mesmo
// jeito, e o Chrome responde "concedido" sem perguntar.
//
// Os sites (web.whatsapp.com etc.) são servidos pelo próprio teste: nada sai para a
// internet. Rodar na pasta da extensão:
//   npm i playwright   # em qualquer pasta; aponte NODE_PATH para o node_modules
//   CHROME_PATH=/caminho/do/chrome NODE_PATH=/pasta/node_modules node tests/e2e/run-e2e.cjs
'use strict';

const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');

const SRC = path.resolve(__dirname, '..', '..');
const OUT = process.env.OUT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'modo-foco-e2e-'));
const LANG = process.env.TEST_LANG || 'pt-BR';

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  — ${extra}` : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, timeout = 8000, step = 200) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try {
      if (await fn()) return true;
    } catch {
      // tenta de novo
    }
    await sleep(step);
  }
  return false;
}

// Cópia da extensão para teste: só o que vai no pacote + permissão de host na instalação
function testCopy() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'modo-foco-ext-'));
  for (const item of ['manifest.json', '_locales', 'icons', 'fonts', 'src']) {
    fs.cpSync(path.join(SRC, item), path.join(dir, item), { recursive: true });
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  manifest.host_permissions = ['*://*/*'];
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return dir;
}

const EXT = testCopy();
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'modo-foco-profile-'));
const hits = {}; // requisições que chegaram "à internet" por host
const errors = [];

async function launch() {
  const ctx = await chromium.launchPersistentContext(PROFILE, {
    headless: true,
    executablePath: process.env.CHROME_PATH || undefined,
    locale: LANG,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-sandbox', `--lang=${LANG}`],
    viewport: { width: 1280, height: 800 },
  });
  await ctx.route(/^https?:\/\/([^/:]+)/, (route) => {
    const host = new URL(route.request().url()).hostname;
    hits[host] = (hits[host] || 0) + 1;
    route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: `<!doctype html><title>${host}</title><h1 id="real">${host}</h1>` });
  });
  let sw = ctx.serviceWorkers()[0];
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 10000 });
  const extId = new URL(sw.url()).host;
  return { ctx, sw, extId };
}

function watch(page, label) {
  page.on('pageerror', (e) => errors.push(`${label}: ${e}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${label}: ${m.text()}`); });
  return page;
}

(async () => {
  let { ctx, sw, extId } = await launch();
  const blockedPrefix = () => `chrome-extension://${extId}/src/blocked.html`;
  const openPopup = async () => {
    const p = watch(await ctx.newPage(), 'popup');
    await p.setViewportSize({ width: 360, height: 600 }); // o tamanho máximo de um popup do Chrome
    await p.goto(`chrome-extension://${extId}/src/popup.html`);
    await p.waitForSelector('#btn-start', { state: 'attached' });
    await sleep(300);
    return p;
  };
  const visit = async (url) => {
    const p = watch(await ctx.newPage(), 'aba');
    await p.goto(url).catch(() => {});
    await waitFor(async () => p.url().startsWith(blockedPrefix()) || (await p.$('#real')), 5000);
    return p;
  };
  const storage = (page) => page.evaluate(() => chrome.storage.local.get(null));
  const popupHeight = (page) => page.evaluate(() => document.documentElement.scrollHeight);
  const clock = (ts) => new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
  const message = (page, msg) => page.evaluate((m) => chrome.runtime.sendMessage(m), msg);

  // ── 1. Lista vazia: não deixa iniciar ──
  let popup = await openPopup();
  check('idioma da interface em pt-BR', /Sites bloqueados/.test(await popup.textContent('#sites-heading')), await popup.textContent('#sites-heading'));
  check('lista vazia: botão Iniciar desativado', await popup.isDisabled('#btn-start'));
  check('lista vazia: explica que precisa de um site', await popup.isVisible('#start-hint') && /pelo menos um site/.test(await popup.textContent('#start-hint')));
  const emptyStart = await message(popup, { type: 'start', minutes: 25 });
  check('lista vazia: o service worker também recusa', emptyStart.ok === false && emptyStart.error === 'emptyList', JSON.stringify(emptyStart));
  await popup.evaluate(() => document.fonts.ready);
  const look = await popup.evaluate(() => ({
    sub: document.querySelector('.brand-sub').textContent,
    bg: getComputedStyle(document.body).backgroundColor,
    sora: document.fonts.check('16px Sora'),
    inter: document.fonts.check('16px Inter'),
    title: getComputedStyle(document.querySelector('.brand-title')).fontFamily,
  }));
  check('design system ANA: fundo Deep Space, Sora e Inter carregadas', look.bg === 'rgb(5, 11, 17)' && look.sora && look.inter && /^Sora/.test(look.title), JSON.stringify(look));
  check('design system ANA: assinatura "A Nova Advocacia"', look.sub === 'A Nova Advocacia');
  const allSuggestions = await popup.$$eval('[data-suggest]', (els) => els.map((e) => e.dataset.suggest));
  check('sugestões de um clique com a lista vazia', allSuggestions.length === 7 && allSuggestions.includes('web.whatsapp.com'), JSON.stringify(allSuggestions));
  const commands = await popup.evaluate(() => chrome.commands.getAll());
  const openCmd = commands.find((c) => c.name === '_execute_action');
  check('atalho de teclado Alt+Shift+F para abrir o popup', openCmd && openCmd.shortcut === 'Alt+Shift+F', JSON.stringify(openCmd));
  check('rodapé mostra o atalho', await popup.isVisible('#shortcut') && /Atalho:\s*Alt\s*\+\s*Shift\s*\+\s*F/.test(await popup.textContent('#shortcut')), await popup.textContent('#shortcut'));
  check('popup vazio cabe nos 600 px', (await popupHeight(popup)) <= 600, String(await popupHeight(popup)));
  await popup.screenshot({ path: path.join(OUT, '01-lista-vazia.png') });

  // ── 2. Domínio inválido ──
  for (const [input, re] of [['instagram', /não é um endereço de site válido/], ['chrome://extensions', /http ou https/], ['192.168.0.1', /não um endereço IP/], ['', /Digite o endereço/]]) {
    await popup.fill('#site-input', input);
    await popup.click('#add-form button[type=submit]');
    await waitFor(async () => popup.isVisible('#site-error'), 2000);
    check(`domínio inválido "${input}": mensagem clara`, re.test(await popup.textContent('#site-error')), await popup.textContent('#site-error'));
  }
  check('domínio inválido: campo marcado como inválido', (await popup.getAttribute('#site-input', 'aria-invalid')) === 'true');
  check('domínio inválido: nada entrou na lista', (await storage(popup)).sites === undefined || (await storage(popup)).sites.length === 0);

  // ── 3. Adicionar (com normalização), duplicado e subdomínio coberto ──
  const add = async (input) => {
    await popup.fill('#site-input', input);
    await popup.click('#add-form button[type=submit]');
    await sleep(500);
  };
  // teclado: Enter no campo adiciona
  await popup.fill('#site-input', 'web.whatsapp.com');
  await popup.focus('#site-input');
  await popup.keyboard.press('Enter');
  await waitFor(async () => (await popup.$$('#site-list li')).length === 1);
  check('teclado: Enter no campo adiciona o site', (await popup.$$('#site-list li')).length === 1);
  await add('https://www.instagram.com/explore/?hl=pt');
  await waitFor(async () => (await popup.$$('#site-list li')).length === 2);
  const listed = await popup.$$eval('#site-list .name', (els) => els.map((e) => e.textContent));
  check('URL completa vira domínio (instagram.com)', JSON.stringify(listed) === JSON.stringify(['web.whatsapp.com', 'instagram.com']), JSON.stringify(listed));
  await add('instagram.com');
  check('duplicado: avisa que já está na lista', /já está na lista/.test(await popup.textContent('#site-error')));
  await add('m.instagram.com');
  check('subdomínio de item da lista: avisa que já está coberto', /Já bloqueado por instagram.com/.test(await popup.textContent('#site-error')), await popup.textContent('#site-error'));
  check('botão Iniciar liberado com a lista preenchida', await popup.isEnabled('#btn-start'));
  const leftSuggestions = await popup.$$eval('[data-suggest]', (els) => els.map((e) => e.dataset.suggest));
  check('sugestões já na lista somem', !leftSuggestions.includes('web.whatsapp.com') && !leftSuggestions.includes('instagram.com') && leftSuggestions.includes('youtube.com'), JSON.stringify(leftSuggestions));

  // aba já aberta antes do foco
  const openTab = await visit('https://web.whatsapp.com/');
  check('antes do foco o WhatsApp Web abre normalmente', Boolean(await openTab.$('#real')));

  // ── 4. Iniciar: confirmação com os sites e o horário ──
  await popup.bringToFront();
  await popup.click('[data-minutes="25"]');
  check('atalho de 25 min marcado', (await popup.getAttribute('[data-minutes="25"]', 'aria-pressed')) === 'true' && (await popup.inputValue('#minutes')) === '25');
  const preview25 = await popup.textContent('#end-preview');
  check('prévia do término antes de iniciar', [clock(Date.now() + 25 * 60000), clock(Date.now() + 25 * 60000 - 60000)].some((t) => preview25 === `25 min · termina às ${t}`), preview25);
  await popup.fill('#site-input', ''); // limpa a última mensagem de erro, que é passageira
  check('popup com 2 sites cabe nos 600 px', (await popupHeight(popup)) <= 600, String(await popupHeight(popup)));
  await popup.fill('#minutes', '0');
  await popup.click('#btn-start');
  check('duração 0 recusada', /de 1 a 720 minutos/.test(await popup.textContent('#minutes-error')));
  await popup.fill('#minutes', '1');
  check('campo livre desmarca os atalhos', (await popup.getAttribute('[data-minutes="25"]', 'aria-pressed')) === 'false');
  check('prévia acompanha o campo livre', /^1 min · termina às \d\d:\d\d$/.test(await popup.textContent('#end-preview')), await popup.textContent('#end-preview'));
  await popup.click('#btn-start');
  await waitFor(async () => popup.isVisible('#confirm'));
  const confirmText = await popup.textContent('#confirm-text');
  const expectedEnd = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(Date.now() + 60000));
  check('confirmação lista os sites e o horário de término',
    confirmText === `Os sites web.whatsapp.com e instagram.com ficarão bloqueados até ${expectedEnd}. Não dá para cancelar. Iniciar?`, confirmText);
  check('confirmação abre com o foco em "Agora não"', await popup.evaluate(() => document.activeElement.id === 'confirm-back'));
  await popup.screenshot({ path: path.join(OUT, '02-confirmacao.png') });
  await popup.click('#confirm-back');
  await sleep(300);
  check('"Agora não" não inicia nada', !(await storage(popup)).focus);
  await popup.click('#btn-start');
  await waitFor(async () => popup.isVisible('#confirm'));
  await popup.keyboard.press('Escape');
  await sleep(300);
  check('teclado: Esc fecha a confirmação sem iniciar', !(await popup.isVisible('#confirm')) && !(await storage(popup)).focus);
  await popup.click('#btn-start');
  await waitFor(async () => popup.isVisible('#confirm'));
  await popup.click('#confirm-ok');
  await waitFor(async () => popup.isVisible('#focus-view'), 5000);
  const s1 = await storage(popup);
  check('foco iniciado com término absoluto gravado', s1.focus && s1.focus.endAt - s1.focus.startedAt === 60000 && JSON.stringify(s1.focus.sites) === JSON.stringify(['web.whatsapp.com', 'instagram.com']), JSON.stringify(s1.focus));

  // ── 5. Bloqueio: aba já aberta, aba nova, subdomínio ──
  await waitFor(async () => openTab.url().startsWith(blockedPrefix()), 5000);
  check('aba do WhatsApp Web que já estava aberta foi redirecionada (marcada para não contar como tentativa)', openTab.url() === `${blockedPrefix()}?site=web.whatsapp.com&from=start`, openTab.url());
  const hitsBefore = hits['web.whatsapp.com'] || 0;
  const newTab = await visit('https://web.whatsapp.com/');
  check('WhatsApp Web em aba nova cai na página de bloqueio', newTab.url() === `${blockedPrefix()}?site=web.whatsapp.com`, newTab.url());
  check('o bloqueio acontece antes de a requisição sair (regra do Chrome)', (hits['web.whatsapp.com'] || 0) === hitsBefore);
  const sub = await visit('https://m.instagram.com/stories/');
  check('subdomínio bloqueado (m.instagram.com)', sub.url() === `${blockedPrefix()}?site=instagram.com`, sub.url());
  const free = await visit('https://example.com/');
  check('site fora da lista abre normalmente', Boolean(await free.$('#real')));
  await waitFor(async () => (await newTab.textContent('#timer')) !== '00:00');
  check('página de bloqueio: título com o site', (await newTab.textContent('#blocked-heading')) === 'web.whatsapp.com está bloqueado');
  const timerA = await newTab.textContent('#timer');
  await sleep(1600);
  const timerB = await newTab.textContent('#timer');
  check('página de bloqueio: contagem regressiva descendo', /^0[01]:[0-5]\d$/.test(timerA) && timerB < timerA, `${timerA} → ${timerB}`);
  check('página de bloqueio: horário de término', (await newTab.textContent('#until')) === `Liberado às ${new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(s1.focus.endAt))}`, await newTab.textContent('#until'));
  check('página de bloqueio: linha com os limites', /aba anônima/.test(await newTab.textContent('.limits')));
  check('ícone mostra o tempo restante', /^1m$/.test(await sw.evaluate(() => chrome.action.getBadgeText({}))));
  check('ícone com as cores ANA (texto escuro sobre ciano)', JSON.stringify(await sw.evaluate(() => chrome.action.getBadgeBackgroundColor({}))) === '[0,240,255,255]'
    && JSON.stringify(await sw.evaluate(() => chrome.action.getBadgeTextColor({}))) === '[2,4,8,255]');
  check('título da aba de bloqueio mostra a contagem', /^0[01]:[0-5]\d · bloqueado$/.test(await newTab.title()), await newTab.title());
  const second = await visit('https://web.whatsapp.com/conversa');
  await waitFor(async () => ((await storage(popup)).focus.attempts || {})['web.whatsapp.com'] === 2, 5000);
  const attemptsNow = (await storage(popup)).focus.attempts || {};
  check('tentativas contadas por site, sem contar a aba trazida no início nem em dobro',
    Object.keys(attemptsNow).length === 2 && attemptsNow['web.whatsapp.com'] === 2 && attemptsNow['instagram.com'] === 1, JSON.stringify(attemptsNow));
  await waitFor(async () => second.isVisible('#attempts'), 4000);
  check('página de bloqueio mostra as tentativas', (await second.textContent('#attempts')) === 'Você já tentou abrir web.whatsapp.com 2 vezes neste foco.', await second.textContent('#attempts'));
  await second.reload();
  await sleep(800);
  check('recarregar a página de bloqueio não conta como tentativa', ((await storage(popup)).focus.attempts || {})['web.whatsapp.com'] === 2);
  await second.screenshot({ path: path.join(OUT, '03a-pagina-de-bloqueio.png') });

  // ── 6. Durante o foco: remover e encurtar falham; adicionar funciona ──
  await popup.bringToFront();
  check('popup: contagem e lista travada', await popup.isVisible('#focus-view') && (await popup.$$('#site-list .lock')).length === 2);
  check('popup: sem botão de remover', (await popup.$$('#site-list .remove')).length === 0);
  const buttons = (await popup.$$eval('button', (els) => els.filter((b) => b.offsetParent).map((b) => b.textContent.trim()))).join(' | ');
  check('popup: sem cancelar, pausar ou encurtar', !/cancel|pausa|encurt|parar/i.test(buttons), buttons);
  check('popup: sem a área de iniciar', await popup.isHidden('#start-view'));
  await waitFor(async () => /3 tentativas/.test(await popup.textContent('#attempts')), 3000);
  check('popup: tentativas bloqueadas no foco', (await popup.textContent('#attempts')) === '3 tentativas bloqueadas neste foco', await popup.textContent('#attempts'));
  check('popup em foco cabe nos 600 px', (await popupHeight(popup)) <= 600, String(await popupHeight(popup)));
  await popup.screenshot({ path: path.join(OUT, '03-popup-em-foco.png') });
  const tries = {
    remover: await message(popup, { type: 'removeSite', site: 'instagram.com' }),
    reiniciarMaisCurto: await message(popup, { type: 'start', minutes: 1 }),
    prolongarNegativo: await message(popup, { type: 'extend', minutes: -1 }),
    prolongarZero: await message(popup, { type: 'extend', minutes: 0 }),
    cancelar: await message(popup, { type: 'cancel' }),
  };
  check('remover site durante o foco é recusado', tries.remover.error === 'locked', JSON.stringify(tries.remover));
  check('encurtar (novo início mais curto) é recusado', tries.reiniciarMaisCurto.error === 'active');
  check('encurtar (prolongar negativo ou zero) é recusado', tries.prolongarNegativo.error === 'invalid' && tries.prolongarZero.error === 'invalid');
  check('não existe pedido de cancelar', tries.cancelar.error === 'unknown');
  const s2 = await storage(popup);
  check('depois das tentativas, lista e término intactos', s2.focus.endAt === s1.focus.endAt && s2.focus.sites.length === 2);

  await add('facebook.com');
  await waitFor(async () => (await popup.$$('#site-list li')).length === 3);
  check('adicionar site durante o foco funciona', (await storage(popup)).focus.sites.includes('facebook.com'));
  const fb = await visit('https://www.facebook.com/');
  check('site adicionado durante o foco já fica bloqueado', fb.url() === `${blockedPrefix()}?site=facebook.com`, fb.url());

  // segunda barreira: navegação que não passa pela regra (ex.: servida pelo service
  // worker do site). Simula tirando as regras e confere o redirecionamento pela aba.
  await sw.evaluate(async () => {
    const rules = await chrome.declarativeNetRequest.getDynamicRules();
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: rules.map((r) => r.id) });
  });
  const viaTab = watch(await ctx.newPage(), 'aba');
  await viaTab.goto('https://instagram.com/').catch(() => {});
  await waitFor(async () => viaTab.url().startsWith(blockedPrefix()), 5000);
  check('segunda barreira: aba que chega ao site sem a regra é redirecionada', viaTab.url() === `${blockedPrefix()}?site=instagram.com`, viaTab.url());
  await message(popup, { type: 'getState' });
  check('as regras são recriadas na reconciliação', (await sw.evaluate(() => chrome.declarativeNetRequest.getDynamicRules())).length === 3);

  // ── 7. Fechar e reabrir o Chrome no meio do foco ──
  const endAt = (await storage(popup)).focus.endAt;
  await ctx.close();
  await sleep(1500);
  ({ ctx, sw, extId } = await launch());
  check('depois de reabrir, ainda faltam segundos de foco', Date.now() < endAt, `${Math.round((endAt - Date.now()) / 1000)} s`);
  const afterRestart = await visit('https://web.whatsapp.com/');
  check('depois de reabrir o Chrome, o WhatsApp Web continua bloqueado', afterRestart.url().startsWith(blockedPrefix()), afterRestart.url());
  popup = await openPopup();
  check('depois de reabrir, o popup mostra a contagem', await popup.isVisible('#focus-view') && (await storage(popup)).focus.endAt === endAt);

  // ── 8. Foco de 1 minuto terminando sozinho ──
  const ended = await waitFor(async () => !(await storage(popup)).focus, Math.max(5000, endAt - Date.now() + 15000), 500);
  check('foco terminou sozinho no horário', ended, `${Math.round((Date.now() - endAt) / 1000)} s depois do término`);
  check('regras de bloqueio removidas', (await sw.evaluate(() => chrome.declarativeNetRequest.getDynamicRules())).length === 0);
  const notes = await sw.evaluate(() => chrome.notifications.getAll());
  check('notificação "Foco concluído" criada', Boolean(notes['focus-done']), JSON.stringify(notes));
  check('ícone sem contador', (await sw.evaluate(() => chrome.action.getBadgeText({}))) === '');
  await waitFor(async () => afterRestart.isVisible('#done-view'), 5000);
  check('página de bloqueio aberta mostra "Foco concluído"', (await afterRestart.textContent('#done-heading')) === 'Foco concluído');
  check('página de bloqueio oferece voltar ao site', (await afterRestart.getAttribute('#open-site', 'href')) === 'https://web.whatsapp.com/');
  const back = await visit('https://web.whatsapp.com/');
  check('depois do fim, o WhatsApp Web abre normalmente', Boolean(await back.$('#real')), back.url());
  await popup.reload();
  await sleep(500);
  check('depois do fim, remover site volta a funcionar', (await popup.$$('#site-list .remove')).length === 3);
  check('popup mostra o resumo do foco concluído', await popup.isVisible('#summary')
    && /^1 min · terminou às \d\d:\d\d\.$/.test(await popup.textContent('#summary-line'))
    && /^\d+ tentativas? bloqueadas?\.$/.test(await popup.textContent('#summary-attempts')),
    `${await popup.textContent('#summary-line')} | ${await popup.textContent('#summary-attempts')}`);
  check('estatística do dia no cabeçalho', (await popup.textContent('#stats-today')) === 'Hoje: 1 foco · 1 min', await popup.textContent('#stats-today'));
  check('histórico guardado só no navegador', ((await storage(popup)).history || []).length === 1);
  check('com o resumo aberto, o popup cabe nos 600 px', (await popupHeight(popup)) <= 600, String(await popupHeight(popup)));
  await popup.screenshot({ path: path.join(OUT, '05-resumo.png') });
  await popup.click('#summary-close');
  await waitFor(async () => popup.isHidden('#summary'), 3000);
  check('fechar o resumo', await popup.isHidden('#summary') && (await storage(popup)).lastFocus.dismissed === true);
  await popup.click('[data-suggest="youtube.com"]');
  await waitFor(async () => (await storage(popup)).sites.includes('youtube.com'), 5000);
  check('sugestão adiciona o site com um clique', (await storage(popup)).sites.includes('youtube.com'));

  // ── 9. Fechar o Chrome e reabrir depois do término (o tempo passa com ele fechado) ──
  await popup.fill('#minutes', '1');
  await popup.click('#btn-start');
  await waitFor(async () => popup.isVisible('#confirm'));
  await popup.click('#confirm-ok');
  await waitFor(async () => popup.isVisible('#focus-view'), 5000);
  const closedEnd = (await storage(popup)).focus.endAt;
  await ctx.close();
  console.log(`      (Chrome fechado; esperando o término ${Math.round((closedEnd - Date.now()) / 1000)} s)`);
  await sleep(Math.max(0, closedEnd - Date.now()) + 3000);
  ({ ctx, sw, extId } = await launch());
  popup = await openPopup();
  const cleared = await waitFor(async () => !(await storage(popup)).focus && (await sw.evaluate(() => chrome.declarativeNetRequest.getDynamicRules())).length === 0, 8000);
  check('Chrome reaberto depois do término: foco e regras limpos', cleared);
  const reopened = await visit('https://instagram.com/');
  check('Chrome reaberto depois do término: site abre', Boolean(await reopened.$('#real')), reopened.url());
  check('Chrome reaberto depois do término: notificação "Foco concluído"', Boolean((await sw.evaluate(() => chrome.notifications.getAll()))['focus-done']));
  await popup.reload();
  await sleep(500);
  check('estatística do dia soma os dois focos', (await popup.textContent('#stats-today')) === 'Hoje: 2 focos · 2 min', await popup.textContent('#stats-today'));

  // ── 10. Prolongar durante o foco (e não encurtar) ──
  await popup.fill('#minutes', '5');
  await popup.click('#btn-start');
  await waitFor(async () => popup.isVisible('#confirm'));
  check('confirmação com 4 sites', /Os sites web.whatsapp.com, instagram.com, facebook.com e youtube.com ficarão bloqueados/.test(await popup.textContent('#confirm-text')), await popup.textContent('#confirm-text'));
  await popup.click('#confirm-ok');
  await waitFor(async () => popup.isVisible('#extend-view'), 5000);
  const before = (await storage(popup)).focus.endAt;
  await popup.click('[data-extend="15"]');
  await waitFor(async () => popup.isVisible('#confirm'));
  check('prolongar pede confirmação com o novo horário', /O bloqueio passa a ir até \d\d:\d\d\. Não dá para desfazer\./.test(await popup.textContent('#confirm-text')), await popup.textContent('#confirm-text'));
  await popup.click('#confirm-ok');
  await waitFor(async () => (await storage(popup)).focus.endAt !== before, 5000);
  const after = (await storage(popup)).focus.endAt;
  check('prolongar 15 min funciona', after - before === 15 * 60000, `${(after - before) / 60000} min`);
  // o popup redesenha depois de pedir o estado ao service worker: espera o redesenho
  const untilText = `Bloqueado até ${clock(after)}`;
  await waitFor(async () => (await popup.textContent('#until')) === untilText, 3000);
  check('"Bloqueado até" acompanha o novo término', (await popup.textContent('#until')) === untilText, await popup.textContent('#until'));
  const tooLong = await message(popup, { type: 'extend', minutes: 720 });
  check('prolongar além de 12 h a partir de agora é recusado', tooLong.error === 'tooLong');
  await popup.screenshot({ path: path.join(OUT, '04-popup-prolongado.png') });

  check('sem erros de console nas páginas da extensão', errors.length === 0, errors.join(' | '));
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} verificações passaram · capturas em ${OUT}`);
  await ctx.close();
  process.exit(failed.length ? 1 : 0);
})().catch((err) => {
  console.error('FALHA:', err);
  process.exit(1);
});
