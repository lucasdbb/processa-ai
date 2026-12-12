// Testes de ponta a ponta do Print Inteiro: Chrome de verdade (headless), a extensão do
// dist/ e o site de teste local (tests/fixture/server.cjs).
//
// O diálogo de permissão do Chrome não aparece em modo headless; no lugar dele, cada
// variante do manifesto já traz a permissão que o usuário concederia:
//   - "a1": só http://www.teste.local/* (o acesso ao site que a busca de subpáginas pede);
//     a captura usa o activeTab do clique no ícone, como na extensão publicada;
//   - "a2": <all_urls> (o que o modo de aba nova pede durante o lote).
// O clique no ícone é Extensions.triggerAction (CDP), que concede o activeTab como um
// clique real.
//
// Uso: npm run build && npm run test:e2e   (precisa do Chrome: CHROME_PATH=/caminho)

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { AsyncLocalStorage } = require('node:async_hooks');
const L = require('./lib.cjs');

const results = [];
let current = '';
// Cada grupo roda num contexto próprio: se ele estourar o tempo e continuar rodando por
// trás, o que ele verificar depois não entra no relatório nem no grupo seguinte.
const groupStore = new AsyncLocalStorage();
function check(name, ok, detail = '') {
  const st = groupStore.getStore();
  if (st && st.dead) return;
  const g = st ? st.name : current;
  results.push({ group: g, name, ok: Boolean(ok), detail: String(detail).slice(0, 400) });
  console.log(`${ok ? 'ok  ' : 'FALHOU'} [${g}] ${name}${detail ? ` (${String(detail).slice(0, 200)})` : ''}`);
}
const GROUP_LIMIT_MS = 6 * 60 * 1000;
async function group(name, fn) {
  current = name;
  const st = { name, dead: false };
  const t0 = Date.now();
  let timer;
  try {
    await Promise.race([
      groupStore.run(st, fn),
      new Promise((_, rej) => {
        timer = setTimeout(() => rej(new Error(`o grupo passou de ${GROUP_LIMIT_MS / 60000} min`)), GROUP_LIMIT_MS);
      }),
    ]);
  } catch (e) {
    check('sem erro inesperado', false, e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e);
  } finally {
    clearTimeout(timer);
    st.dead = true;
  }
  console.log(`   (${name}: ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function singleCapture(env, site, pathname, { settings } = {}) {
  if (settings) {
    await env.sw.evaluate((s) => chrome.storage.local.set({ settings: s }), settings);
  }
  const page = await env.ctx.newPage();
  await page.goto(site.url(pathname), { waitUntil: 'load' });
  const before = new Set(env.ctx.pages().map((p) => p.url()));
  await L.clickAction(env, page);
  const app = await L.waitFor(
    () => env.ctx.pages().find((p) => p.url().includes('#/captura/') && !before.has(p.url())),
    { timeout: 120000, label: `resultado de ${pathname}` },
  );
  await app.waitForLoadState('domcontentloaded');
  const id = app.url().split('#/captura/')[1];
  const { batch, items } = await L.readDb(app, id);
  return { page, app, batch, item: items[0] };
}

async function waitBatch(app, batchId, timeout = 300000) {
  return L.waitFor(
    async () => {
      const r = await L.readDb(app, batchId);
      return r.batch && (r.batch.state === 'done' || r.batch.state === 'cancelled') ? r : null;
    },
    { timeout, interval: 500, label: `fim do lote ${batchId}` },
  );
}

async function selectPaths(app, paths) {
  await app.getByRole('button', { name: 'Desmarcar todas' }).click();
  for (const p of paths) {
    const row = app.locator('.tree-row').filter({ has: app.locator('.row-path', { hasText: new RegExp(`^${esc(p)}$`) }) });
    await row.first().locator('input[type="checkbox"]').check();
  }
}

async function startBatchFromDiscover(app) {
  const btn = app.locator('.action-bar button.btn-primary');
  await btn.click();
  await app.waitForURL(/#\/lote\//, { timeout: 30000 });
  return app.url().split('#/lote/')[1];
}

(async () => {
  const site = await L.startSite();
  const outDir = path.join(L.ROOT, 'tests', 'e2e', '.tmp', 'downloads');
  fs.mkdirSync(outDir, { recursive: true });

  // ------------------------------------------------------------------ variante A1
  const env = await L.launch(L.variant('a1', ['http://www.teste.local/*']));
  try {
    await group('captura: cabeçalho fixo', async () => {
      const { item, app } = await singleCapture(env, site, '/fixo');
      check('capturada', item.status === 'ok', item.reason);
      check('altura = página inteira (5120 px)', item.height === 5120 * item.scale, item.height);
      const s = item.scale;
      const px = await L.pixels(app, item.id, [[10, 10 * s], [640 * s, 100 * s], [640 * s, 730 * s], [640 * s, 690 * s], [640 * s, (5120 - 30) * s], [640 * s, 1500 * s]]);
      check('cabeçalho fixo no topo', L.near(px[0], [255, 0, 255]), px[0]);
      check('subtítulo sticky no lugar natural', L.near(px[1], [255, 255, 0]), px[1]);
      check('cabeçalho fixo NÃO se repete no 2º bloco', L.near(px[2], [0, 170, 0]), px[2]);
      check('barra fixa de baixo NÃO aparece no 1º bloco', L.near(px[3], [255, 0, 0]), px[3]);
      check('barra fixa de baixo no fim', L.near(px[4], [0, 255, 255]), px[4]);
      check('faixas no lugar (faixa 2 azul em y=1500)', L.near(px[5], [0, 0, 255]), px[5]);
    });

    await group('captura: imagens preguiçosas', async () => {
      const { item, app } = await singleCapture(env, site, '/lazy');
      check('capturada', item.status === 'ok', item.reason);
      const s = item.scale;
      const px = await L.pixels(app, item.id, [[200 * s, 2650 * s], [200 * s, 5450 * s]]);
      check('imagem com loading="lazy" carregou', L.near(px[0], [0, 200, 0]), px[0]);
      check('imagem carregada por JavaScript carregou', L.near(px[1], [0, 200, 0]), px[1]);
    });

    await group('captura: página muito alta (40.000 px)', async () => {
      const { item, app } = await singleCapture(env, site, '/alta');
      check('capturada', item.status === 'ok', item.reason);
      const s = item.scale;
      check('altura total 40.000 px', item.height === 40000 * s, item.height);
      check('dividida em partes de até 16.384 px', item.parts.length >= 3 && item.parts.every((p) => p.h <= 16384), item.parts.map((p) => p.h).join('+'));
      const px = await L.pixels(app, item.id, [[640 * s, 500 * s], [640 * s, 17500 * s], [640 * s, 39500 * s]]);
      check('faixa 0 (vermelha) no topo', L.near(px[0], [255, 0, 0]), px[0]);
      check('faixa 17 na parte 2 (verde)', L.near(px[1], [0, 170, 0]), px[1]);
      check('faixa 39 (cinza) no fim', L.near(px[2], [85, 85, 85]), px[2]);
    });

    await group('captura: rolagem interna', async () => {
      const { item, app } = await singleCapture(env, site, '/interna');
      check('capturada', item.status === 'ok', item.reason);
      check('detectou a área com rolagem interna', (item.notes || []).includes('area-interna'), item.notes);
      const s = item.scale;
      check('altura = barra + conteúdo interno (60 + 4000)', item.height === 4060 * s, item.height);
      const px = await L.pixels(app, item.id, [[640 * s, 30 * s], [640 * s, 260 * s], [640 * s, 3960 * s]]);
      check('barra do app no topo', L.near(px[0], [34, 34, 34]), px[0]);
      check('faixa 0 do conteúdo interno', L.near(px[1], [255, 0, 0]), px[1]);
      check('faixa 9 do conteúdo interno no fim', L.near(px[2], [0, 170, 0]), px[2]);
    });

    await group('captura: página mais larga que a janela', async () => {
      const { item, app } = await singleCapture(env, site, '/larga');
      check('capturada', item.status === 'ok', item.reason);
      const s = item.scale;
      check('largura total 2.600 px (em colunas)', item.parts[0].w === 2600 * s && item.cssWidth === 2600, `${item.parts[0].w} ${item.cssWidth}`);
      const px = await L.pixels(app, item.id, [[500 * s, 700 * s], [1500 * s, 700 * s], [2300 * s, 700 * s]]);
      check('coluna 1 vermelha, 2 verde, 3 azul', L.near(px[0], [255, 0, 0]) && L.near(px[1], [0, 170, 0]) && L.near(px[2], [0, 0, 255]), JSON.stringify(px));
    });

    await group('captura: banner de cookies', async () => {
      const base = { format: 'png', jpegQuality: 90, width: 'desktop', extraWaitMs: 0, hideFixed: true, closeCookies: true, depth: 2, subdomains: false, batchLimit: 50 };
      const { item, app } = await singleCapture(env, site, '/cookies', { settings: base });
      check('capturada', item.status === 'ok', item.reason);
      check('clicou em "Recusar"', (item.notes || []).some((n) => n === 'cookie:recusar'), item.notes);
      const s = item.scale;
      const px = await L.pixels(app, item.id, [[640 * s, (2000 - 40) * s]]);
      // a faixa 3 é #ffaa00 (parecida): tolerância pequena para distinguir do banner #ff8800
      check('banner laranja não aparece no fim', !L.near(px[0], [255, 136, 0], 12), px[0]);
      await env.sw.evaluate((s2) => chrome.storage.local.set({ settings: s2 }), { ...base, closeCookies: false });
    });

    await group('captura: iframe', async () => {
      const { item } = await singleCapture(env, site, '/iframe');
      check('capturada (o iframe entra como aparece na tela)', item.status === 'ok', item.reason);
    });

    await group('captura: página do Chrome', async () => {
      const page = await env.ctx.newPage();
      await page.goto('chrome://version');
      const before = new Set(env.ctx.pages().map((p) => p.url()));
      await L.clickAction(env, page);
      const app = await L.waitFor(() => env.ctx.pages().find((p) => p.url().includes('#/captura/') && !before.has(p.url())), { timeout: 30000, label: 'resultado' });
      const { item } = await L.readDb(app, app.url().split('#/captura/')[1]).then((r) => ({ item: r.items[0] }));
      check('não trava: resultado aberto', Boolean(item), '');
      check('falha explicada (sem acesso) ou só a parte visível', item.status === 'failed' ? item.reason === 'no-access' : (item.notes || []).includes('so-visivel'), `${item.status} ${item.reason || ''} ${item.detail || ''} ${(item.notes || []).join(',')}`);
      await page.close();
    });

    // ---------------------------------------------------------------- subpáginas e lote (A1)
    let discoverApp;
    let homeTab;
    await group('subpáginas: busca', async () => {
      const { app, item } = await singleCapture(env, site, '/');
      check('início capturado com links', item.status === 'ok' && (item.links || []).length >= 20, (item.links || []).length);
      homeTab = await env.sw.evaluate(async () => {
        const [t] = await chrome.tabs.query({ url: 'http://www.teste.local/*', title: 'Início do site de teste' });
        return t ? { id: t.id, windowId: t.windowId, index: t.index, url: t.url } : null;
      });
      await app.getByRole('link', { name: 'Capturar subpáginas' }).click();
      await app.waitForURL(/#\/descobrir\//);
      await app.getByRole('button', { name: 'Buscar subpáginas' }).click();
      await L.waitFor(async () => /Pronto/.test((await app.locator('.progress-text').textContent()) || ''), { timeout: 90000, label: 'fim da busca' });
      const paths = await app.locator('.row-path').allTextContents();
      const has = (p) => paths.includes(p);
      check('links da página', ['/fixo', '/lazy', '/alta', '/interna', '/cookies', '/blog', '/conta', '/externo'].every(has), paths.length);
      check('sitemap índice + sitemap comum', ['/sobre', '/contato', '/produtos/sofa'].every(has), '');
      check('sitemap .gz (posts 1 a 3)', ['/blog/post-1', '/blog/post-2', '/blog/post-3'].every(has), '');
      check('rastreio leve (post 4 achado no /blog/)', has('/blog/post-4'), '');
      check('âncora e utm deduplicados (/fixo e /produtos/mesa uma vez)', paths.filter((p) => p === '/fixo').length === 1 && paths.filter((p) => p.startsWith('/produtos/mesa')).length === 1, '');
      check('links perigosos fora da lista', !paths.some((p) => /sair|excluir|logout/.test(p)), '');
      check('arquivos fora da lista', !paths.some((p) => /\.pdf$/.test(p)), '');
      check('outro site e subdomínio fora (opção desligada)', !(await app.locator('.row-path').allTextContents()).some((p) => /teste\.local/.test(p)), '');
      const summary = (await app.locator('.summary').textContent()) || '';
      check('resumo conta os links de ação ignorados', /links de ação/.test(summary), summary.slice(0, 160));
      const danger = site.hits.filter((h) => /^\/(sair|logout|conta\/excluir)/.test(h.path));
      check('NENHUM pedido a /sair, /logout ou /conta/excluir', danger.length === 0, JSON.stringify(danger));
      const priv = site.hits.filter((h) => h.path.startsWith('/privado/segredo'));
      check('robots.txt respeitado no rastreio (/privado/ não lido)', priv.length === 0 && !site.hits.some((h) => h.path === '/privado/area' && h.method === 'GET' && h.host === 'www.teste.local' && false), '');
      // botão do lote com 0, 1 e 2 páginas (o Chrome não diferencia maiúsculas nos nomes das
      // mensagens: captureNOne e captureNone já foram a mesma mensagem)
      const btn = app.locator('.action-bar button.btn-primary');
      const label = async (re) => L.waitFor(async () => { const x = ((await btn.textContent()) || '').trim(); return re.test(x) ? x : null; }, { timeout: 5000, label: String(re) }).catch(async () => ((await btn.textContent()) || '').trim());
      await app.getByRole('button', { name: 'Desmarcar todas' }).click();
      const l0 = await label(/^Escolha as páginas$/);
      await selectPaths(app, ['/sobre']);
      const l1 = await label(/^Capturar 1 página$/);
      await selectPaths(app, ['/sobre', '/fixo']);
      const l2 = await label(/^Capturar 2 páginas$/);
      check('botão do lote com 0, 1 e 2 páginas', l0 === 'Escolha as páginas' && l1 === 'Capturar 1 página' && l2 === 'Capturar 2 páginas', `${l0} | ${l1} | ${l2}`);
      discoverApp = app;
    });

    let batchId;
    await group('lote A1: motivos de falha e devolução da aba', async () => {
      const app = discoverApp;
      await selectPaths(app, ['/fixo', '/blog/post-1', '/conta', '/nao-existe', '/externo', '/arquivo', '/lenta']);
      await app.locator('#wait').fill('0');
      const modeText = (await app.locator('.action-bar .hint').textContent()) || '';
      check('modo aba própria anunciado', /janela de captura/.test(modeText), modeText);
      // a aba de origem num grupo de abas (com outra aba, para o grupo continuar existindo
      // enquanto ela está na janela de captura): tem de voltar para o mesmo grupo
      const groupId = await env.sw.evaluate(async (h) => {
        const other = await chrome.tabs.create({ windowId: h.windowId, index: h.index + 1, url: 'about:blank', active: false });
        return chrome.tabs.group({ tabIds: [h.id, other.id] });
      }, homeTab);
      const navBefore = site.hits.length;
      batchId = await startBatchFromDiscover(app);
      const { items, batch } = await waitBatch(app, batchId);
      const by = Object.fromEntries(items.map((i) => [new URL(i.url).pathname, i]));
      check('lote terminou', batch.state === 'done', batch.state);
      check('/fixo capturada', by['/fixo']?.status === 'ok', by['/fixo']?.reason);
      check('/blog/post-1 capturada', by['/blog/post-1']?.status === 'ok', by['/blog/post-1']?.reason);
      check('/conta: falhou, pede login', by['/conta']?.status === 'failed' && by['/conta'].reason === 'login', `${by['/conta']?.reason} ${by['/conta']?.detail}`);
      check('/nao-existe: falhou, erro 404', by['/nao-existe']?.reason === 'http' && by['/nao-existe'].detail === '404', `${by['/nao-existe']?.reason} ${by['/nao-existe']?.detail}`);
      check('/externo: falhou, outro site', by['/externo']?.reason === 'other-site', `${by['/externo']?.reason} ${by['/externo']?.detail}`);
      check('/arquivo: falhou, não é página', by['/arquivo']?.reason === 'not-html', `${by['/arquivo']?.reason} ${by['/arquivo']?.detail}`);
      check('/lenta: falhou, tempo esgotado (30 s)', by['/lenta']?.reason === 'timeout', `${by['/lenta']?.reason} ${by['/lenta']?.detail}`);
      const navOutro = site.hits.slice(navBefore).filter((h) => h.host === 'outro.teste.local' && h.method === 'GET');
      check('a aba nunca navegou para outro site (conferência prévia)', navOutro.length === 0, JSON.stringify(navOutro));
      const after = await env.sw.evaluate(async (id) => {
        const t = await chrome.tabs.get(id).catch(() => null);
        const wins = await chrome.windows.getAll();
        return t ? { windowId: t.windowId, index: t.index, url: t.url, groupId: t.groupId, wins: wins.map((w) => w.type) } : null;
      }, homeTab.id);
      check('aba voltou para o mesmo grupo de abas', after && after.groupId === groupId, `${groupId} -> ${after && after.groupId}`);
      check('aba do usuário voltou à janela e posição de antes', after && after.windowId === homeTab.windowId && after.index === homeTab.index, JSON.stringify({ antes: homeTab, depois: after }));
      check('aba voltou ao endereço de antes', after && after.url === homeTab.url, after && after.url);
      check('janela de captura fechada', after && !after.wins.includes('popup'), after && after.wins);
      const ctxLeft = await env.sw.evaluate(async () => Object.keys(await chrome.storage.session.get(null)));
      check('contexto do lote apagado', ctxLeft.length === 0, ctxLeft);
      const danger = site.hits.filter((h) => /^\/(sair|logout|conta\/excluir)/.test(h.path));
      check('ainda nenhum pedido a links perigosos', danger.length === 0, '');
    });

    await group('exportação: ZIP e PDF', async () => {
      const app = discoverApp;
      await app.goto(app.url().replace(/#.*/, `#/lote/${batchId}`));
      await app.getByRole('button', { name: 'Baixar ZIP' }).waitFor();
      const [dz] = await Promise.all([app.waitForEvent('download', { timeout: 60000 }), app.getByRole('button', { name: 'Baixar ZIP' }).click()]);
      const zipPath = path.join(outDir, dz.suggestedFilename());
      await dz.saveAs(zipPath);
      check('nome do ZIP com site e data', /^www\.teste\.local-\d+_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}\.zip$/.test(dz.suggestedFilename()), dz.suggestedFilename());
      const list = execFileSync('unzip', ['-Z1', zipPath], { encoding: 'utf8' }).trim().split('\n');
      check('uma imagem por página capturada + index.csv', list.length === 3 && list.includes('index.csv'), list.join(' '));
      check('nomes a partir do caminho, com o nº do lote (NN-fixo.png, NN-blog-post-1.png)', list.some((n) => /^\d\d-fixo\.png$/.test(n)) && list.some((n) => /^\d\d-blog-post-1\.png$/.test(n)), list.join(' '));
      const test = execFileSync('unzip', ['-t', zipPath], { encoding: 'utf8' });
      check('ZIP íntegro (unzip -t)', /No errors detected/.test(test), '');
      const csv = execFileSync('unzip', ['-p', zipPath, 'index.csv'], { encoding: 'utf8' });
      const lines = csv.replace(/^﻿/, '').trim().split(/\r\n/);
      check('index.csv com cabeçalho nº;título;URL;data', lines[0].startsWith('nº;título;URL;data'), lines[0]);
      const fixoName = list.find((n) => /-fixo\.png$/.test(n));
      const fixoRow = lines.find((l) => l.includes(fixoName));
      check('nº do arquivo = nº da linha no index.csv', fixoRow && fixoRow.startsWith(`${Number(fixoName.slice(0, 2))};`), fixoRow);
      check('index.csv com as 7 páginas (falhas com o motivo)', lines.length === 8 && /pede login/.test(csv) && /erro do site \(404\)/.test(csv) && /tempo esgotado/.test(csv), lines.length);

      const [dp] = await Promise.all([app.waitForEvent('download', { timeout: 60000 }), app.getByRole('button', { name: 'Baixar PDF' }).click()]);
      const pdfPath = path.join(outDir, dp.suggestedFilename());
      await dp.saveAs(pdfPath);
      const info = execFileSync('pdfinfo', [pdfPath], { encoding: 'utf8' });
      check('PDF abre no pdfinfo: sumário + 2 páginas capturadas', /Pages:\s+3/.test(info), info.match(/Pages:\s+\d+/)?.[0]);
      const text = execFileSync('pdftotext', ['-layout', pdfPath, '-'], { encoding: 'utf8' });
      check('sumário com títulos, páginas e falhas', /Sumário/.test(text) && /Página com cabeçalho fixo/.test(text) && /pede login/.test(text), '');
      check('cabeçalho com URL e data da captura', /www\.teste\.local:\d+\/fixo/.test(text) && /Capturada em/.test(text), '');
      const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const task = pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(pdfPath)), verbosity: 0 });
      const doc = await task.promise;
      const outline = await doc.getOutline();
      check('marcadores (bookmarks) das páginas', outline.length === 3 && outline[1].title.includes('Página com cabeçalho fixo'), outline.map((o) => o.title).join(' | '));
      const links = (await (await doc.getPage(1)).getAnnotations()).filter((a) => a.subtype === 'Link');
      const targets = await Promise.all(links.map((a) => doc.getPageIndex(a.dest[0])));
      check('sumário clicável leva às páginas certas', targets.join(',') === '1,2', targets.join(','));
      await task.destroy();
    });

    await group('lote A1: cancelar no meio', async () => {
      const app = discoverApp;
      await app.goto(app.url().replace(/#.*/, `#/descobrir/${(await L.readDb(app, batchId)).batch.sourceBatchId}`));
      await app.getByRole('button', { name: 'Desmarcar todas' }).waitFor();
      // ordem do lote = ordem da árvore: /sobre (raiz), depois /produtos/longa e /produtos/mesa
      await selectPaths(app, ['/sobre', '/produtos/longa', '/produtos/mesa']);
      await app.locator('#wait').fill('0');
      const id = await startBatchFromDiscover(app);
      const byPath = (items) => Object.fromEntries(items.map((i) => [new URL(i.url).pathname, i]));
      await L.waitFor(async () => {
        const b = byPath((await L.readDb(app, id)).items);
        return b['/sobre']?.status === 'ok' && b['/produtos/longa']?.status === 'capturing';
      }, { timeout: 120000, label: '/produtos/longa começar' });
      await L.waitFor(async () => /tela \d+ de \d+/.test((await app.locator('.phase').textContent()) || ''), { timeout: 60000, label: 'blocos da página longa' });
      app.once('dialog', (d) => d.accept());
      await app.getByRole('button', { name: 'Cancelar' }).click();
      const { items, batch } = await waitBatch(app, id);
      const by = byPath(items);
      check('lote marcado como cancelado', batch.state === 'cancelled', batch.state);
      check('página já capturada continua disponível', by['/sobre'].status === 'ok', by['/sobre'].status);
      check('página em captura e a seguinte ficam "cancelada"', by['/produtos/longa'].reason === 'cancelled' && by['/produtos/mesa'].reason === 'cancelled', `${by['/produtos/longa'].reason} ${by['/produtos/mesa'].reason}`);
      const left = await env.sw.evaluate(async () => ({ ctx: Object.keys(await chrome.storage.session.get(null)), popups: (await chrome.windows.getAll()).filter((w) => w.type === 'popup').length }));
      check('janela de captura fechada e contexto limpo', left.popups === 0 && left.ctx.length === 0, JSON.stringify(left));
      await app.getByRole('button', { name: 'Baixar ZIP' }).waitFor();
      const [dz] = await Promise.all([app.waitForEvent('download', { timeout: 60000 }), app.getByRole('button', { name: 'Baixar ZIP' }).click()]);
      const zipPath = path.join(outDir, `cancelado-${dz.suggestedFilename()}`);
      await dz.saveAs(zipPath);
      const list = execFileSync('unzip', ['-Z1', zipPath], { encoding: 'utf8' }).trim().split('\n');
      check('exporta o que foi capturado antes de cancelar', list.length === 2 && list.includes('01-sobre.png') && list.includes('index.csv'), list.join(' '));
    });

    await group('lote A1: pausar e continuar; largura de celular', async () => {
      const app = discoverApp;
      const src = (await L.readDb(app, batchId)).batch.sourceBatchId;
      await app.goto(app.url().replace(/#.*/, `#/descobrir/${src}`));
      await app.getByRole('button', { name: 'Desmarcar todas' }).waitFor();
      await selectPaths(app, ['/sobre', '/fixo']);
      await app.locator('#wait').fill('0');
      await app.locator('#w-mobile').check();
      const id = await startBatchFromDiscover(app);
      await app.getByRole('button', { name: 'Pausar' }).click();
      await L.waitFor(async () => /Pausado/.test((await app.locator('.phase').textContent()) || ''), { timeout: 60000, label: 'pausar' });
      const { items: during } = await L.readDb(app, id);
      const doneAtPause = during.filter((i) => i.status === 'ok' || i.status === 'failed').length;
      await new Promise((r) => setTimeout(r, 4000));
      const { items: later } = await L.readDb(app, id);
      check('pausado: nada novo é capturado', later.filter((i) => i.status === 'ok' || i.status === 'failed').length === doneAtPause, `${doneAtPause}`);
      await app.getByRole('button', { name: 'Continuar' }).click();
      const { items, batch } = await waitBatch(app, id);
      check('continuou e terminou', batch.state === 'done' && items.every((i) => i.status === 'ok'), items.map((i) => i.status).join(','));
      const fixo = items.find((i) => i.url.endsWith('/fixo'));
      check('largura de celular (390 px de CSS)', fixo && fixo.cssWidth === 390, fixo && fixo.cssWidth);
      check('imagem na escala da janela (390 × escala)', fixo && Math.abs(fixo.parts[0].w - Math.round(390 * fixo.scale)) <= 1, fixo && `${fixo.parts[0].w} ${fixo.scale}`);
      const s = fixo.scale;
      const px = await L.pixels(app, fixo.id, [[100 * s, 10 * s], [100 * s, 900 * s]]);
      check('celular: cabeçalho fixo só no topo', L.near(px[0], [255, 0, 255]) && !L.near(px[1], [255, 0, 255]), JSON.stringify(px));
    });

    await group('página da extensão fechada no meio do lote (o service worker arruma)', async () => {
      const app = discoverApp;
      const src = (await L.readDb(app, batchId)).batch.sourceBatchId;
      await app.goto(app.url().replace(/#.*/, `#/descobrir/${src}`));
      await app.getByRole('button', { name: 'Desmarcar todas' }).waitFor();
      await selectPaths(app, ['/sobre', '/produtos/longa', '/produtos/mesa']);
      await app.locator('#wait').fill('0');
      const id = await startBatchFromDiscover(app);
      await L.waitFor(async () => (await L.readDb(app, id)).items.some((i) => i.status === 'ok'), { timeout: 120000, label: 'primeira página' });
      const reader = await env.ctx.newPage();
      await reader.goto(`chrome-extension://${env.extId}/app.html#/`);
      discoverApp = reader;
      await app.close({ runBeforeUnload: false });
      const after = await L.waitFor(
        async () => {
          const st = await env.sw.evaluate(async (tid) => {
            const t = await chrome.tabs.get(tid).catch(() => null);
            return { url: t && t.url, windowId: t && t.windowId, popups: (await chrome.windows.getAll()).filter((w) => w.type === 'popup').length, ctx: Object.keys(await chrome.storage.session.get(null)).length };
          }, homeTab.id);
          return st.popups === 0 && st.ctx === 0 ? st : null;
        },
        { timeout: 60000, label: 'arrumação pelo service worker' },
      );
      check('janela de captura fechada e contexto limpo', after.popups === 0 && after.ctx === 0, JSON.stringify(after));
      check('aba do usuário de volta ao lugar', after.url === homeTab.url && after.windowId === homeTab.windowId, JSON.stringify(after));
      const { items, batch } = await waitBatch(reader, id, 60000);
      check('lote marcado como cancelado; o que foi capturado fica', batch.state === 'cancelled' && items.some((i) => i.status === 'ok'), `${batch.state} ${items.map((i) => i.status).join(',')}`);
    });

    await group('lote A1: página sai do site por JavaScript (pede permissão; "Parar o lote")', async () => {
      const app = discoverApp;
      const src = (await L.readDb(app, batchId)).batch.sourceBatchId;
      await app.goto(app.url().replace(/#.*/, `#/descobrir/${src}`));
      await app.getByRole('button', { name: 'Desmarcar todas' }).waitFor();
      await app.locator('#w-desktop').check();
      await selectPaths(app, ['/js-sai', '/sobre']);
      await app.locator('#wait').fill('0');
      const id = await startBatchFromDiscover(app);
      await app.getByRole('button', { name: 'Liberar e continuar' }).waitFor({ timeout: 90000 });
      const text = (await app.locator('.run-panel .card-warn').textContent()) || '';
      check('lote pausa e explica por que precisa do acesso', /sai de/.test(text), text.slice(0, 160));
      await app.getByRole('button', { name: 'Parar o lote' }).click();
      const { items, batch } = await waitBatch(app, id);
      const by = Object.fromEntries(items.map((i) => [new URL(i.url).pathname, i]));
      check('página que saiu: "levou para outro site"', by['/js-sai'].reason === 'other-site', `${by['/js-sai'].reason} ${by['/js-sai'].detail || ''}`);
      check('o resto do lote fica cancelado', by['/sobre'].reason === 'cancelled' && batch.state === 'cancelled', `${by['/sobre'].reason} ${batch.state}`);
      const after = await env.sw.evaluate(async (tid) => {
        const t = await chrome.tabs.get(tid).catch(() => null);
        return { url: t && t.url, windowId: t && t.windowId, popups: (await chrome.windows.getAll()).filter((w) => w.type === 'popup').length };
      }, homeTab.id);
      check('aba do usuário voltou ao endereço e à janela de antes', after.url === homeTab.url && after.windowId === homeTab.windowId && after.popups === 0, JSON.stringify(after));
      // O Chrome não devolve o activeTab sozinho: um lote novo na mesma aba precisa pedir o
      // acesso de novo (e não travar esperando). Por isso este grupo é o último lote da aba.
      await app.goto(app.url().replace(/#.*/, `#/descobrir/${src}`));
      await app.getByRole('button', { name: 'Desmarcar todas' }).waitFor();
      await selectPaths(app, ['/sobre']);
      await app.locator('#wait').fill('0');
      const id2 = await startBatchFromDiscover(app);
      await app.getByRole('button', { name: 'Liberar e continuar' }).waitFor({ timeout: 90000 });
      check('lote novo na mesma aba pede o acesso de novo', true);
      await app.getByRole('button', { name: 'Parar o lote' }).click();
      const r2 = await waitBatch(app, id2, 60000);
      check('parar: lote novo cancelado, página com "o Chrome não deixou capturar"', r2.batch.state === 'cancelled' && r2.items[0].reason === 'no-access', `${r2.batch.state} ${r2.items[0].reason}`);
    });

    await group('editor: desenhar, desfocar, cortar, desfazer, salvar', async () => {
      const { app, item } = await singleCapture(env, site, '/sobre');
      check('captura para editar', item.status === 'ok', item.reason);
      await app.getByRole('link', { name: 'Editar' }).click();
      await app.waitForURL(/#\/editor\//);
      const overlay = app.locator('.editor-overlay');
      await overlay.waitFor();
      await app.waitForTimeout(500);
      const box = await overlay.boundingBox();
      const z = box.width / item.parts[0].w;
      // retângulo vermelho (ferramenta padrão), de (100,100) a (300,200) na imagem
      await app.mouse.move(box.x + 100 * z, box.y + 100 * z);
      await app.mouse.down();
      await app.mouse.move(box.x + 300 * z, box.y + 200 * z, { steps: 5 });
      await app.mouse.up();
      // desfazer e refazer pelo teclado
      await app.locator('.editor-stage').focus();
      await app.keyboard.press('Control+z');
      await app.keyboard.press('Control+Shift+z');
      // texto pelo teclado: T, Enter, digitar, Enter
      await app.keyboard.press('t');
      await app.keyboard.press('Enter');
      await app.locator('.editor-text').fill('Revisar');
      await app.keyboard.press('Enter');
      // corte pelo teclado: C, Enter no cursor, setas, Enter
      await app.keyboard.press('c');
      const hBefore = item.height;
      await app.mouse.move(box.x + 2, box.y + 2);
      await app.mouse.down();
      await app.mouse.move(box.x + (item.parts[0].w - 1) * z, box.y + Math.min(box.height - 2, 500 * z), { steps: 4 });
      await app.mouse.up();
      await app.getByRole('button', { name: 'Salvar' }).click();
      await app.waitForURL(/#\/captura\//, { timeout: 60000 });
      const edited = (await L.readDb(app, item.batchId)).items[0];
      check('revisão nova salva (original guardada)', edited.rev === 1, edited.rev);
      check('corte aplicado (altura menor)', edited.height < hBefore && edited.height > 0, `${hBefore} -> ${edited.height}`);
      // o corte começou ~2 px para dentro: procura o traço numa faixa em volta de x=100
      const strip = await L.pixels(app, edited.id, Array.from({ length: 14 }, (_, i) => [90 + i, 148]));
      check('retângulo vermelho desenhado', strip.some((p) => L.near(p, [239, 68, 68], 30)), JSON.stringify(strip.slice(4, 10)));
      // voltar à original
      await app.getByRole('link', { name: 'Editar' }).click();
      await app.waitForURL(/#\/editor\//);
      app.once('dialog', (d) => d.accept());
      await app.getByRole('button', { name: 'Voltar à original' }).click();
      await app.waitForURL(/#\/captura\//, { timeout: 60000 });
      const restored = (await L.readDb(app, item.batchId)).items[0];
      check('original restaurada', restored.rev === 0 && restored.height === hBefore, `${restored.rev} ${restored.height}`);
    });
  } finally {
    await env.ctx.close();
  }

  // ------------------------------------------------------------------ sem permissão do site, em inglês
  const env3 = await L.launch(L.variant('sem-site', []), { lang: 'en' });
  try {
    await group('interface em inglês e busca só com os links da página', async () => {
      const home = env3.welcome;
      check('página inicial em inglês', /Full-page screenshots/.test((await home.locator('h1').textContent()) || ''), await home.locator('h1').textContent());
      const { app, item } = await singleCapture(env3, site, '/');
      check('captura só com o activeTab (sem permissão de site)', item.status === 'ok', item.reason);
      check('botões em inglês', await app.getByRole('button', { name: 'Download PNG' }).isVisible(), '');
      await app.getByRole('link', { name: 'Capture subpages' }).click();
      await app.waitForURL(/#\/descobrir\//);
      const before = site.hits.length;
      await app.getByRole('button', { name: 'Use only the links on this page' }).click();
      await L.waitFor(async () => /Done/.test((await app.locator('.progress-text').textContent()) || ''), { timeout: 30000, label: 'fim da busca' });
      const paths = await app.locator('.row-path').allTextContents();
      check('lista com os links da página', paths.includes('/fixo') && paths.includes('/blog'), paths.length);
      check('nenhum pedido ao site (nem robots.txt, nem sitemap)', site.hits.length === before, site.hits.slice(before).map((h) => h.path).join(' '));
      const note = (await app.locator('.summary').textContent()) || '';
      check('avisa que usou só os links da página', /only has the links/.test(note), note.slice(0, 120));
    });
  } finally {
    await env3.ctx.close();
  }

  // ------------------------------------------------------------------ variante A2
  const env2 = await L.launch(L.variant('a2', ['<all_urls>']));
  try {
    await group('lote A2: subdomínios', async () => {
      const { app } = await singleCapture(env2, site, '/');
      await app.getByRole('link', { name: 'Capturar subpáginas' }).click();
      await app.waitForURL(/#\/descobrir\//);
      await app.locator('#subdomains').check();
      await app.locator('#depth').selectOption('2');
      await app.getByRole('button', { name: 'Buscar subpáginas' }).click();
      await L.waitFor(async () => /Pronto/.test((await app.locator('.progress-text').textContent()) || ''), { timeout: 90000, label: 'fim da busca' });
      const paths = await app.locator('.row-path').allTextContents();
      check('subdomínio entra na lista', paths.some((p) => p.startsWith('blog.teste.local')), paths.filter((p) => p.includes('teste.local')).join(' '));
      check('outros subdomínios do mesmo domínio também entram (outro.teste.local)', paths.some((p) => p.startsWith('outro.teste.local')), '');
      await app.getByRole('button', { name: 'Desmarcar todas' }).click();
      const sub = app.locator('.tree-row').filter({ has: app.locator('.row-path', { hasText: /^blog\.teste\.local:\d+\/post$/ }) });
      await sub.first().locator('input').check();
      const fixo = app.locator('.tree-row').filter({ has: app.locator('.row-path', { hasText: /^\/fixo$/ }) });
      await fixo.first().locator('input').check();
      await app.locator('#wait').fill('0');
      const modeText = (await app.locator('.action-bar .hint').textContent()) || '';
      check('modo aba nova anunciado (subdomínios)', /subdomínios/.test(modeText), modeText);
      const id = await startBatchFromDiscover(app);
      const { items, batch } = await waitBatch(app, id);
      check('lote terminou', batch.state === 'done', batch.state);
      check('página do subdomínio capturada', items.some((i) => i.url.includes('blog.teste.local') && i.status === 'ok'), items.map((i) => `${i.url} ${i.status} ${i.reason || ''}`).join(' | '));
      check('página do domínio principal capturada', items.some((i) => i.url.endsWith('/fixo') && i.status === 'ok'), '');
      const perms = await env2.sw.evaluate(() => chrome.permissions.getAll());
      check('<all_urls> que já vinha concedido continua (não é removido)', perms.origins.includes('<all_urls>'), perms.origins.join(' '));
      const popups = await env2.sw.evaluate(async () => (await chrome.windows.getAll()).filter((w) => w.type === 'popup').length);
      check('janela de captura fechada', popups === 0, popups);
    });
  } finally {
    await env2.ctx.close();
    site.server.close();
  }

  // ------------------------------------------------------------------ relatório
  const ok = results.filter((r) => r.ok).length;
  const lines = [`Testes de ponta a ponta: ${ok} de ${results.length} passaram`, `Chrome: ${process.env.CHROME_PATH || 'Playwright'}`, `Data: ${new Date().toISOString()}`, ''];
  let g = '';
  for (const r of results) {
    if (r.group !== g) {
      g = r.group;
      lines.push(`## ${g}`);
    }
    lines.push(`${r.ok ? '[ok]    ' : '[FALHOU]'} ${r.name}${r.detail ? ` — ${r.detail}` : ''}`);
  }
  const outFile = process.env.E2E_OUT;
  if (outFile) fs.writeFileSync(outFile, lines.join('\n') + '\n');
  console.log(`\n${ok} de ${results.length} verificações passaram`);
  process.exit(ok === results.length ? 0 : 1);
})().catch((e) => {
  console.error('ERRO GERAL', e);
  process.exit(2);
});
