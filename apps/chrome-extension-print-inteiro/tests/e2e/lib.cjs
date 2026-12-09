// Utilidades dos testes de ponta a ponta: Chrome com a extensão, site de teste, clique no
// ícone (Extensions.triggerAction, que concede o activeTab como um clique de verdade) e
// leitura do banco da extensão.
const { chromium } = require('playwright');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../fixture/server.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const DIST = path.join(ROOT, 'dist');

/** Cópia do dist com host_permissions de teste (substitui o diálogo de permissão do Chrome). */
function variant(name, hostPermissions) {
  const dir = path.join(__dirname, '.tmp', name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.cpSync(DIST, dir, { recursive: true });
  const mf = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  if (hostPermissions.length) mf.host_permissions = hostPermissions;
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(mf, null, 2));
  return dir;
}

async function startSite() {
  const { server, hits } = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  return { server, hits, port, url: (p, host = 'www') => `http://${host}.teste.local:${port}${p}` };
}

async function launch(extDir, { lang = 'pt-BR', proxy, resolverRules = 'MAP *.teste.local 127.0.0.1' } = {}) {
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-e2e-'));
  const ctx = await chromium.launchPersistentContext(userDir, {
    headless: true,
    executablePath: process.env.CHROME_PATH || undefined,
    locale: lang,
    acceptDownloads: true,
    // sites reais: pelo proxy do ambiente (o certificado dele já está no repositório NSS)
    ...(proxy ? { proxy: { server: proxy } } : {}),
    // no Linux, o idioma da interface do Chrome (e do chrome.i18n) vem do ambiente
    env: { ...process.env, LANGUAGE: lang.replace('-', '_'), LANG: `${lang.replace('-', '_')}.UTF-8` },
    args: [
      `--disable-extensions-except=${extDir}`,
      `--load-extension=${extDir}`,
      '--no-sandbox',
      '--enable-unsafe-extension-debugging',
      `--host-resolver-rules=${resolverRules}`,
      `--lang=${lang}`,
    ],
  });
  let sw = ctx.serviceWorkers()[0];
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  const extId = new URL(sw.url()).host;
  const browserCdp = await ctx.browser().newBrowserCDPSession();
  // na instalação a extensão abre a página inicial: espera ela aparecer antes de testar
  // (senão ela vira a aba ativa no meio do primeiro teste)
  const welcome = await waitFor(() => ctx.pages().find((p) => p.url().startsWith(`chrome-extension://${extId}/app.html`)), { timeout: 15000, label: 'página inicial' }).catch(() => null);
  return { ctx, sw, extId, browserCdp, userDir, welcome };
}

/**
 * Clique no ícone da extensão na aba que mostra `urlPart`, como o usuário faria: a aba
 * vem para a frente (o ícone age na aba ativa da janela) e o clique concede o activeTab.
 */
async function clickAction(env, target) {
  const pg = typeof target === 'string' ? env.ctx.pages().find((p) => p.url() === target || p.url().includes(target)) : target;
  if (pg) await pg.bringToFront();
  const url = pg ? pg.url() : target;
  const { targetInfos } = await env.browserCdp.send('Target.getTargets', { filter: [{ type: 'tab' }] });
  const t = targetInfos.find((x) => x.url === url) || targetInfos.find((x) => x.url.includes(url));
  if (!t) throw new Error(`aba não encontrada: ${url} (${targetInfos.map((x) => x.url).join(', ')})`);
  await env.browserCdp.send('Extensions.triggerAction', { id: env.extId, targetId: t.targetId });
}

async function waitFor(fn, { timeout = 60000, interval = 250, label = 'condição' } = {}) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeout) {
    // cada tentativa também tem prazo: um evaluate que nunca responde não trava a bateria
    let timer;
    try {
      last = await Promise.race([
        Promise.resolve().then(fn),
        new Promise((_, rej) => {
          timer = setTimeout(() => rej(new Error('tentativa sem resposta')), Math.max(1, timeout - (Date.now() - t0)));
        }),
      ]);
      if (last) return last;
    } catch (e) {
      last = e;
    } finally {
      clearTimeout(timer);
    }
    await new Promise((r) => setTimeout(r, interval));
  }
  throw new Error(`tempo esgotado esperando ${label}${last instanceof Error ? `: ${last.message}` : ''}`);
}

/** A aba da extensão com o endereço que contém `hashPart`. */
async function appPage(env, hashPart, timeout = 90000) {
  return waitFor(() => env.ctx.pages().find((p) => p.url().startsWith(`chrome-extension://${env.extId}/app.html`) && p.url().includes(hashPart)), { timeout, label: `página ${hashPart}` });
}

/** Lê lotes e páginas do IndexedDB da extensão (na página da extensão). */
async function readDb(page, batchId) {
  return page.evaluate(async (id) => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('print-inteiro');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const get = (store, key) => new Promise((res) => {
      const r = db.transaction(store).objectStore(store).get(key);
      r.onsuccess = () => res(r.result);
    });
    const all = (store) => new Promise((res) => {
      const r = db.transaction(store).objectStore(store).getAll();
      r.onsuccess = () => res(r.result);
    });
    const batch = await get('batches', id);
    const items = (await all('items')).filter((i) => i.batchId === id).sort((a, b) => a.n - b.n);
    return { batch, items };
  }, batchId);
}

/**
 * Cor de pixels da imagem final de uma página (y em px do dispositivo, na imagem inteira,
 * atravessando as partes). Devolve [[r,g,b], ...].
 */
async function pixels(page, itemId, points) {
  return page.evaluate(async ({ itemId, points }) => {
    const db = await new Promise((res) => {
      const r = indexedDB.open('print-inteiro');
      r.onsuccess = () => res(r.result);
    });
    const item = await new Promise((res) => {
      const r = db.transaction('items').objectStore('items').get(itemId);
      r.onsuccess = () => res(r.result);
    });
    const out = [];
    let top = 0;
    const tops = item.parts.map((p) => {
      const t = top;
      top += p.h;
      return t;
    });
    const cache = {};
    for (const [x, y] of points) {
      const idx = tops.findIndex((t, i) => y >= t && y < t + item.parts[i].h);
      if (idx < 0) {
        out.push(null);
        continue;
      }
      if (!cache[idx]) {
        const rec = await new Promise((res) => {
          const r = db.transaction('parts').objectStore('parts').get([itemId, item.rev, idx]);
          r.onsuccess = () => res(r.result);
        });
        const bmp = await createImageBitmap(rec.blob);
        const c = new OffscreenCanvas(bmp.width, bmp.height);
        c.getContext('2d').drawImage(bmp, 0, 0);
        cache[idx] = c.getContext('2d');
      }
      const d = cache[idx].getImageData(Math.round(x), Math.round(y - tops[idx]), 1, 1).data;
      out.push([d[0], d[1], d[2]]);
    }
    return out;
  }, { itemId, points });
}

const near = (rgb, target, tol = 40) => rgb && rgb.every((v, i) => Math.abs(v - target[i]) <= tol);

module.exports = { ROOT, DIST, variant, startSite, launch, clickAction, waitFor, appPage, readDb, pixels, near };
