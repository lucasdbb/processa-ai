// Teste do pacote da Web Store: descompacta pacote/print-inteiro-<versão>.zip (sem
// nenhuma permissão de teste) e confere no Chrome que ele carrega e captura só com o
// activeTab do clique no ícone, como a pessoa vai usar depois de instalar.
// Uso: sh scripts/build-zip.sh && node tests/e2e/run-pacote.cjs

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const L = require('./lib.cjs');

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 300) });
  console.log(`${ok ? 'ok    ' : 'FALHOU'} ${name}${detail ? ` (${String(detail).slice(0, 200)})` : ''}`);
};

(async () => {
  const version = JSON.parse(fs.readFileSync(path.join(L.ROOT, 'public', 'manifest.json'), 'utf8')).version;
  const zip = path.join(L.ROOT, 'pacote', `print-inteiro-${version}.zip`);
  check('pacote existe', fs.existsSync(zip), zip);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-pacote-'));
  execFileSync('unzip', ['-q', zip, '-d', dir]);
  const mf = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  check('sem host_permissions obrigatórias', !mf.host_permissions, JSON.stringify(mf.host_permissions));
  check('permissões: activeTab, scripting, storage, unlimitedStorage', [...mf.permissions].sort().join(',') === 'activeTab,scripting,storage,unlimitedStorage', mf.permissions.join(','));
  check('<all_urls> só como opcional', JSON.stringify(mf.optional_host_permissions) === '["<all_urls>"]', JSON.stringify(mf.optional_host_permissions));

  const site = await L.startSite();
  const env = await L.launch(dir);
  const errors = [];
  try {
    const info = await env.sw.evaluate(async () => ({
      name: chrome.i18n.getMessage('extName'),
      granted: await chrome.permissions.getAll(),
      allUrls: await chrome.permissions.contains({ origins: ['<all_urls>'] }),
    }));
    check('nome em português', info.name === 'Print Inteiro: página e site em PNG e PDF', info.name);
    check('nenhum acesso a sites na instalação', info.granted.origins.length === 0 && !info.allUrls, JSON.stringify(info.granted.origins));
    check('página inicial aberta na instalação', Boolean(env.welcome), env.welcome && env.welcome.url());
    if (env.welcome) env.welcome.on('pageerror', (e) => errors.push(e.message));

    const page = await env.ctx.newPage();
    await page.goto(site.url('/fixo'));
    const before = new Set(env.ctx.pages().map((p) => p.url()));
    await L.clickAction(env, page);
    const app = await L.waitFor(() => env.ctx.pages().find((p) => p.url().includes('#/captura/') && !before.has(p.url())), { timeout: 90000, label: 'resultado' });
    app.on('pageerror', (e) => errors.push(e.message));
    app.on('console', (m) => {
      if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text());
    });
    const { items } = await L.readDb(app, app.url().split('#/captura/')[1]);
    check('captura só com o clique no ícone (activeTab)', items[0].status === 'ok' && items[0].height === 5120 * items[0].scale, `${items[0].status} ${items[0].height}`);
    await app.getByRole('button', { name: 'Baixar PNG' }).waitFor();
    const [dl] = await Promise.all([app.waitForEvent('download', { timeout: 30000 }), app.getByRole('button', { name: 'Baixar PNG' }).click()]);
    const png = path.join(dir, dl.suggestedFilename());
    await dl.saveAs(png);
    const head = fs.readFileSync(png).subarray(0, 8).toString('hex');
    check('download do PNG pela página da extensão (sem a permissão downloads)', head === '89504e470d0a1a0a', `${dl.suggestedFilename()} ${head}`);
    await app.goto(app.url().replace(/#.*/, '#/'));
    await app.locator('h1').waitFor();
    await app.locator('.history-row').first().waitFor({ timeout: 15000 }).catch(() => undefined);
    check('histórico mostra a captura', (await app.locator('.history-row').count()) >= 1, await app.locator('.history-row').count());
    check('sem erros de script nas páginas da extensão', errors.length === 0, errors.join(' | '));
  } finally {
    await env.ctx.close();
    site.server.close();
  }
  const ok = results.filter((r) => r.ok).length;
  const text = [`Teste do pacote ${path.basename(zip)}: ${ok} de ${results.length} passaram`, `Data: ${new Date().toISOString()}`, '', ...results.map((r) => `${r.ok ? '[ok]    ' : '[FALHOU]'} ${r.name}${r.detail ? ` — ${r.detail}` : ''}`)].join('\n');
  if (process.env.PACOTE_OUT) fs.writeFileSync(process.env.PACOTE_OUT, `${text}\n`);
  console.log(`\n${ok} de ${results.length}`);
  process.exit(ok === results.length ? 0 : 1);
})().catch((e) => {
  console.error('ERRO GERAL', e);
  process.exit(2);
});
