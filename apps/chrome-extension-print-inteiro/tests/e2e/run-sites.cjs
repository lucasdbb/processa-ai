// Roteiro em 3 sites públicos reais (um blog, uma loja, uma landing), executado por
// script no Chrome headless. Cada caso do roteiro manual (docs/ROTEIRO-MANUAL.md) vira um
// status: ok, falhou (com o motivo) ou não executado.
//
// Cuidados com sites de terceiros: profundidade 1 (só links da página e sitemap), poucas
// páginas por lote, intervalo padrão entre páginas, robots.txt respeitado no rastreio.
// O diálogo de permissão do site é substituído por host_permissions só para os 3 sites.
//
// Uso: npm run build && node tests/e2e/run-sites.cjs  (precisa de internet; usa o
// HTTPS_PROXY do ambiente, se houver). Grava SITES_OUT (markdown), se definido.

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const L = require('./lib.cjs');

const SITES = [
  { kind: 'blog', name: 'Blog do WordPress', start: 'https://wordpress.org/news/', origin: 'https://wordpress.org/*' },
  { kind: 'loja', name: 'Books to Scrape (loja fictícia para testes)', start: 'https://books.toscrape.com/', origin: 'https://books.toscrape.com/*' },
  { kind: 'landing', name: 'Firefox (página de produto)', start: 'https://www.firefox.com/pt-BR/', origin: 'https://www.firefox.com/*' },
];

const CASES = ['captura da página inicial', 'lista descoberta', 'seleção', 'captura no computador (lote)', 'exportar ZIP', 'exportar PDF', 'captura no celular (lote)', 'cancelar no meio', 'editor'];

async function waitBatch(app, id, timeout = 600000) {
  return L.waitFor(async () => {
    const r = await L.readDb(app, id);
    return r.batch && (r.batch.state === 'done' || r.batch.state === 'cancelled') ? r : null;
  }, { timeout, interval: 1000, label: 'fim do lote' });
}

async function gotoDiscover(app, srcBatchId) {
  await app.goto(app.url().replace(/#.*/, `#/descobrir/${srcBatchId}`));
  await app.getByRole('button', { name: 'Desmarcar todas' }).waitFor({ timeout: 30000 });
}

/**
 * Como uma pessoa faria: parte da seleção que a extensão sugere (links da página primeiro)
 * e fica com as `n` primeiras, sem a página de partida (já capturada).
 */
async function pick(app, n, startPath) {
  const rows = app.locator('.tree-row');
  const total = await rows.count();
  const suggested = [];
  for (let i = 0; i < total; i++) {
    const row = rows.nth(i);
    if (await row.locator('input').isChecked()) suggested.push(((await row.locator('.row-path').textContent()) || '').trim());
  }
  const want = suggested.filter((p) => p && p !== startPath && `${p}/` !== startPath).slice(0, n);
  await app.getByRole('button', { name: 'Desmarcar todas' }).click();
  for (const p of want) {
    const row = rows.filter({ has: app.locator('.row-path', { hasText: new RegExp(`^${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) }).first();
    await row.locator('input').check();
  }
  return want;
}

async function start(app) {
  await app.locator('.action-bar button.btn-primary').click();
  await app.waitForURL(/#\/lote\//, { timeout: 30000 });
  return app.url().split('#/lote/')[1];
}

(async () => {
  const outDir = path.join(L.ROOT, 'tests', 'e2e', '.tmp', 'sites-saida');
  fs.mkdirSync(outDir, { recursive: true });
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  const env = await L.launch(L.variant('sites', SITES.map((s) => s.origin)), { proxy });
  const report = [];
  try {
    for (const site of SITES) {
      const st = Object.fromEntries(CASES.map((c) => [c, { status: 'não executado', detail: '' }]));
      const set = (c, ok, detail = '') => {
        st[c] = { status: ok ? 'ok' : 'falhou', detail: String(detail).slice(0, 300) };
        console.log(`${ok ? 'ok    ' : 'FALHOU'} [${site.kind}] ${c} ${detail}`);
      };
      try {
        // 1. captura da página inicial
        const page = await env.ctx.newPage();
        await page.goto(site.start, { waitUntil: 'load', timeout: 60000 });
        const before = new Set(env.ctx.pages().map((p) => p.url()));
        await L.clickAction(env, page);
        const app = await L.waitFor(() => env.ctx.pages().find((p) => p.url().includes('#/captura/') && !before.has(p.url())), { timeout: 240000, label: 'resultado' });
        const srcId = app.url().split('#/captura/')[1];
        const single = (await L.readDb(app, srcId)).items[0];
        set(CASES[0], single.status === 'ok', single.status === 'ok' ? `${single.parts[0].w} × ${single.height} px, ${single.parts.length} parte(s), ${(single.links || []).length} links${single.notes?.length ? `, avisos: ${single.notes.join(', ')}` : ''}` : `${single.reason} ${single.detail || ''}`);
        await app.screenshot({ path: path.join(outDir, `${site.kind}-resultado.png`) });

        // 2. lista descoberta (profundidade 1: links da página e sitemap)
        await app.getByRole('link', { name: 'Capturar subpáginas' }).click();
        await app.waitForURL(/#\/descobrir\//);
        await app.locator('#depth').selectOption('1');
        await app.getByRole('button', { name: 'Buscar subpáginas' }).click();
        await L.waitFor(async () => /Pronto|parou/.test((await app.locator('.progress-text').textContent()) || ''), { timeout: 300000, interval: 1000, label: 'fim da busca' });
        const found = await app.locator('.row-path').count();
        const summary = ((await app.locator('.summary').textContent()) || '').replace(/\s+/g, ' ');
        set(CASES[1], found > 1, `${found} páginas; ${summary.slice(0, 220)}`);
        await app.screenshot({ path: path.join(outDir, `${site.kind}-subpaginas.png`) });

        // 3. seleção
        const startPath = new URL(site.start).pathname;
        const chosen = await pick(app, 3, startPath);
        const counter = (await app.locator('.counter').textContent()) || '';
        set(CASES[2], chosen.length === 3 && counter.startsWith('3'), `${chosen.join(', ')} (${counter})`);

        // 4. lote no computador (padrões: PNG, 1440 px, espera 1,5 s)
        const id = await start(app);
        const { items, batch } = await waitBatch(app, id);
        const okItems = items.filter((i) => i.status === 'ok');
        // falha com motivo legítimo (arquivo, outro site, erro do site, login) é o comportamento certo
        const legit = items.filter((i) => i.status === 'failed' && ['not-html', 'other-site', 'http', 'login'].includes(i.reason));
        set(CASES[3], batch.state === 'done' && okItems.length >= 1 && okItems.length + legit.length === items.length, items.map((i) => `${new URL(i.url).pathname} ${i.status === 'ok' ? `${i.cssWidth}px ${i.parts[0].w}×${i.height}` : `${i.reason} ${i.detail || ''}`}`).join(' | '));
        await app.screenshot({ path: path.join(outDir, `${site.kind}-lote.png`) });

        // 5 e 6. exportar
        if (okItems.length) {
          const [dz] = await Promise.all([app.waitForEvent('download', { timeout: 120000 }), app.getByRole('button', { name: 'Baixar ZIP' }).click()]);
          const zipPath = path.join(outDir, `${site.kind}-${dz.suggestedFilename()}`);
          await dz.saveAs(zipPath);
          const list = execFileSync('unzip', ['-Z1', zipPath], { encoding: 'utf8' }).trim().split('\n');
          const okZip = /No errors detected/.test(execFileSync('unzip', ['-t', zipPath], { encoding: 'utf8' }));
          set(CASES[4], okZip && list.includes('index.csv') && list.length >= okItems.length + 1, `${dz.suggestedFilename()}: ${list.join(', ')}`);
          const [dp] = await Promise.all([app.waitForEvent('download', { timeout: 180000 }), app.getByRole('button', { name: 'Baixar PDF' }).click()]);
          const pdfPath = path.join(outDir, `${site.kind}-${dp.suggestedFilename()}`);
          await dp.saveAs(pdfPath);
          const info = execFileSync('pdfinfo', [pdfPath], { encoding: 'utf8' });
          const pages = Number(/Pages:\s+(\d+)/.exec(info)?.[1] || 0);
          set(CASES[5], pages >= 1 + okItems.length, `${dp.suggestedFilename()}: ${pages} páginas, ${(fs.statSync(pdfPath).size / 1e6).toFixed(1)} MB`);
        }

        // páginas que deram certo no lote do computador (para celular, cancelar e editor)
        const good = okItems.map((i) => {
          const u = new URL(i.url);
          const p = u.pathname.length > 1 ? u.pathname.replace(/\/$/, '') : u.pathname;
          return p + u.search;
        });
        const choose = async (paths) => {
          await app.getByRole('button', { name: 'Desmarcar todas' }).click();
          for (const p of paths) {
            const esc = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            await app.locator('.tree-row').filter({ has: app.locator('.row-path', { hasText: new RegExp(`^${esc}$`) }) }).first().locator('input').check();
          }
          return paths;
        };

        // 7. lote no celular (1 página)
        await gotoDiscover(app, srcId);
        const one = good.length ? await choose(good.slice(0, 1)) : await pick(app, 1, startPath);
        await app.locator('#w-mobile').check();
        const idm = await start(app);
        const rm = await waitBatch(app, idm);
        const m = rm.items[0];
        set(CASES[6], m.status === 'ok' && m.cssWidth === 390, `${one[0]}: ${m.status === 'ok' ? `${m.cssWidth}px de CSS, imagem ${m.parts[0].w}×${m.height}` : `${m.reason} ${m.detail || ''}`}`);
        await app.locator('#w-desktop').check().catch(() => undefined);

        // 8. cancelar no meio
        await gotoDiscover(app, srcId);
        await app.locator('#w-desktop').check();
        if (good.length >= 2) await choose(good.slice(0, 3));
        else await pick(app, 3, startPath);
        const idc = await start(app);
        await L.waitFor(async () => (await L.readDb(app, idc)).items.some((i) => i.status === 'ok'), { timeout: 240000, interval: 500, label: 'primeira página capturada' });
        app.once('dialog', (d) => d.accept());
        await app.getByRole('button', { name: 'Cancelar' }).click();
        const rc = await waitBatch(app, idc);
        const kept = rc.items.filter((i) => i.status === 'ok').length;
        const cancelled = rc.items.filter((i) => i.reason === 'cancelled').length;
        const popups = await env.sw.evaluate(async () => (await chrome.windows.getAll()).filter((w) => w.type === 'popup').length);
        const otherFail = rc.items.filter((i) => i.status === 'failed' && i.reason !== 'cancelled').length;
        set(CASES[7], rc.batch.state === 'cancelled' && cancelled >= 1 && kept + cancelled + otherFail === rc.items.length && popups === 0, `${kept} capturada(s) mantida(s), ${cancelled} cancelada(s), ${otherFail} com outro motivo; janela de captura fechada: ${popups === 0}`);

        // 9. editor
        const target = okItems[0];
        if (target) {
          await app.goto(app.url().replace(/#.*/, `#/editor/${id}/${target.id}`));
          const overlay = app.locator('.editor-overlay');
          await overlay.waitFor({ timeout: 30000 });
          await app.waitForTimeout(800);
          const box = await overlay.boundingBox();
          await app.mouse.move(box.x + 40, box.y + 40);
          await app.mouse.down();
          await app.mouse.move(box.x + 240, box.y + 160, { steps: 5 });
          await app.mouse.up();
          await app.keyboard.press('b');
          await app.mouse.move(box.x + 260, box.y + 40);
          await app.mouse.down();
          await app.mouse.move(box.x + 460, box.y + 160, { steps: 5 });
          await app.mouse.up();
          await app.screenshot({ path: path.join(outDir, `${site.kind}-editor.png`) });
          await app.getByRole('button', { name: 'Salvar' }).click();
          await app.waitForURL(/#\/lote\//, { timeout: 120000 });
          const edited = (await L.readDb(app, id)).items.find((i) => i.id === target.id);
          set(CASES[8], edited.rev === 1, `retângulo + desfoque salvos como revisão ${edited.rev}`);
        }
      } catch (e) {
        console.log(`ERRO [${site.kind}]`, e.message);
        const pending = CASES.find((c) => st[c].status === 'não executado');
        if (pending) st[pending] = { status: 'falhou', detail: `erro: ${e.message.split('\n')[0]}` };
      }
      report.push({ site, st });
    }
  } finally {
    await env.ctx.close();
  }
  const lines = [`# Roteiro em sites reais: resultado`, '', `Executado por script (tests/e2e/run-sites.cjs) no Chrome ${process.env.CHROME_PATH ? `(${process.env.CHROME_PATH})` : ''} headless, em ${new Date().toISOString()}.`, ''];
  for (const { site, st } of report) {
    lines.push(`## ${site.kind}: ${site.name} (${site.start})`, '', '| caso | status | detalhe |', '| --- | --- | --- |');
    for (const c of CASES) lines.push(`| ${c} | ${st[c].status} | ${st[c].detail.replace(/\|/g, '/')} |`);
    lines.push('');
  }
  if (process.env.SITES_OUT) fs.writeFileSync(process.env.SITES_OUT, lines.join('\n'));
  console.log(lines.join('\n'));
})().catch((e) => {
  console.error('ERRO GERAL', e);
  process.exit(2);
});
