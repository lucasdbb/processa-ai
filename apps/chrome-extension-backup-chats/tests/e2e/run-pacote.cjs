// Confere o pacote da loja (não o dist/): descompacta pacote/backup-chats-<versão>.zip num
// perfil limpo do Chrome, abre o painel com a página falsa no endereço do WhatsApp Web e faz
// uma exportação curta. Usa o comando unzip do sistema.
//   sh scripts/build-zip.sh
//   CHROME_PATH=/caminho/do/chrome NODE_PATH=/pasta/com/playwright/node_modules node tests/e2e/run-pacote.cjs
'use strict';
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const zipPath = process.argv[2] || path.join(ROOT, 'pacote', `backup-chats-${VERSION}.zip`);
const fixturePath = path.join(ROOT, 'tests', 'fixture', 'whatsapp-falso.html');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (name, ok, detail = '') => {
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === '' ? '' : `  — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
};

(async () => {
  const ext = fs.mkdtempSync(path.join(os.tmpdir(), 'pacote-ext-'));
  execFileSync('unzip', ['-q', zipPath, '-d', ext]);
  const downloads = fs.mkdtempSync(path.join(os.tmpdir(), 'pacote-dl-'));
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'pacote-prof-')), {
    headless: true,
    executablePath: process.env.CHROME_PATH || undefined,
    acceptDownloads: true,
    downloadsPath: downloads,
    locale: 'pt-BR',
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-sandbox', '--lang=pt-BR'],
  });
  const fixture = fs.readFileSync(fixturePath, 'utf8');
  await ctx.route('https://web.whatsapp.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fixture }));
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  const extId = new URL(sw.url()).host;
  const man = await sw.evaluate(() => chrome.runtime.getManifest());
  console.log(`pacote ${path.basename(zipPath)} · ${fs.readdirSync(ext, { recursive: true }).length} itens · Chrome ${ctx.browser() ? ctx.browser().version() : ''}`);
  check('service worker do pacote iniciou', /background\.js$/.test(sw.url()), sw.url());
  check(`manifest: versão ${VERSION}, nome traduzido, sem campo key`, man.version === VERSION && !('key' in man) && /Backup de Chats|Chat Backup/.test(man.name), { version: man.version, name: man.name });
  check('permissões: só as quatro e o host do WhatsApp Web',
    JSON.stringify([...man.permissions].sort()) === JSON.stringify(['downloads', 'offscreen', 'sidePanel', 'storage']) &&
    JSON.stringify(man.host_permissions) === JSON.stringify(['https://web.whatsapp.com/*']), { p: man.permissions, h: man.host_permissions });

  const errors = [];
  const wa = await ctx.newPage();
  await wa.goto('https://web.whatsapp.com/');
  await wa.waitForFunction(() => window.__fixture && window.__fixture.ready, null, { timeout: 15000 });
  const panel = await ctx.newPage();
  panel.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  panel.on('pageerror', (e) => errors.push(String(e)));
  await panel.setViewportSize({ width: 400, height: 1000 });
  await panel.goto(`chrome-extension://${extId}/sidepanel/sidepanel.html`);
  await panel.waitForFunction(() => document.querySelectorAll('.chat-row').length >= 45, null, { timeout: 60000 }).catch(() => {});
  check('painel lê a lista pelos dados internos, com a ponte do pacote (44 + 1 arquivada)', (await panel.locator('.chat-row').count()) === 45, await panel.locator('.chat-row').count());
  check('painel diz que lê pelos dados do WhatsApp Web', /dados do WhatsApp Web/.test(await panel.textContent('#list-source')), await panel.textContent('#list-source'));
  const fonts = await panel.evaluate(async () => { await document.fonts.ready; return { sora: document.fonts.check('600 16px Sora'), inter: document.fonts.check('16px Inter') }; });
  check('fontes Sora e Inter do pacote carregadas', fonts.sora && fonts.inter, fonts);

  await panel.locator('.chat-row').filter({ has: panel.locator('.chat-name[title="Ana Souza"]') }).locator('input').check();
  await panel.click('#btn-export');
  const end = Date.now() + 120000;
  let job = null;
  while (Date.now() < end) {
    job = await panel.evaluate(() => chrome.storage.session.get('job').then((d) => d.job || null));
    if (job && job.state === 'done' && job.output && job.output.state !== 'saving') break;
    await sleep(500);
  }
  check('exportação de uma conversa termina e o .zip é salvo', job && job.endReason === 'done' && job.output.state === 'saved', job && { end: job.endReason, out: job.output && job.output.state });
  const item = job && job.output ? await sw.evaluate((id) => chrome.downloads.search({ id }).then((r) => r[0] || null), job.output.downloadId) : null;
  const list = item && item.filename && fs.existsSync(item.filename) ? execFileSync('unzip', ['-Z1', item.filename], { encoding: 'utf8' }).trim().split('\n') : [];
  const fx = await wa.evaluate(() => ({ opened: window.__fixture.opened, forbidden: window.__fixture.forbidden }));
  check('nenhuma conversa aberta e nada marcado', fx.opened.length === 0 && fx.forbidden.length === 0, fx);
  check('o .zip baixado tem a conversa, as mídias e o relatório',
    list.includes('conversas/Ana Souza/conversa.html') && list.some((n) => n.startsWith('conversas/Ana Souza/midias/')) && list.includes('relatorio.txt'), list.length);
  check('sem erros de console no painel', errors.length === 0, errors.slice(0, 3));
  await ctx.close();
  console.log(fails ? `${fails} falha(s)` : 'pacote ok');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
