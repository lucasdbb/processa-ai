// Gera as imagens da Chrome Web Store (store/images/<idioma>/): capturas de 1280 × 800 da
// interface e a promo pequena de 440 × 280 (https://developer.chrome.com/docs/webstore/images).
// Usa um site de demonstração fictício servido aqui mesmo ("Ateliê Exemplo"), sem marcas
// de terceiros. Uso: npm run build && node scripts/store-images.cjs  (precisa do Chrome)

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const L = require('../tests/e2e/lib.cjs');

const OUT = path.join(__dirname, '..', 'store', 'images');

const CSS = `body{margin:0;font:17px/1.6 Georgia,serif;color:#2b2420;background:#fbf7f2}
header{position:sticky;top:0;display:flex;justify-content:space-between;align-items:center;padding:18px 48px;background:#fffaf4;border-bottom:1px solid #eadfd2;z-index:5}
header b{font-size:22px;letter-spacing:.04em} nav a{margin-left:22px;color:#7a4a2a;text-decoration:none}
.hero{padding:90px 48px;background:linear-gradient(135deg,#f3d9b8,#e9b48f 55%,#c9805b);color:#2b1a10}
.hero h1{font-size:54px;margin:0 0 12px;max-width:720px;line-height:1.1}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:28px;padding:56px 48px}
.card{background:#fff;border:1px solid #eadfd2;border-radius:14px;overflow:hidden}
.card div{height:190px} .card p{padding:0 18px 16px} .card h3{padding:12px 18px 0;margin:0}
section{padding:40px 48px} footer{padding:48px;background:#2b2420;color:#f3e6d8}`;
const tile = (c) => `<div style="background:${c}"></div>`;
const layout = (lang, title, body) =>
  `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>${title}</title><style>${CSS}</style></head><body>
  <header><b>${lang === 'en' ? 'Example Studio' : 'Ateliê Exemplo'}</b><nav><a href="/">${lang === 'en' ? 'Home' : 'Início'}</a><a href="/produtos/">${lang === 'en' ? 'Shop' : 'Loja'}</a><a href="/blog/">Blog</a><a href="/sobre">${lang === 'en' ? 'About' : 'Sobre'}</a><a href="/contato">${lang === 'en' ? 'Contact' : 'Contato'}</a><a href="/sair">${lang === 'en' ? 'Log out' : 'Sair'}</a></nav></header>
  ${body}<footer>© 2026 · ${lang === 'en' ? 'demo website for screenshots' : 'site de demonstração para capturas'}</footer></body></html>`;

function demoSite(lang) {
  const en = lang === 'en';
  const products = en ? ['Blue mug', 'Sand bowl', 'Clay vase', 'Tea set'] : ['Caneca azul', 'Tigela areia', 'Vaso de barro', 'Jogo de chá'];
  const posts = en ? ['How we fire our clay', 'Choosing glazes', 'Studio diary: winter'] : ['Como queimamos o barro', 'Escolhendo esmaltes', 'Diário do ateliê: inverno'];
  const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const colors = ['#c9805b', '#7b9e89', '#5b7fa6', '#d9a441', '#a86b8f', '#8c6e54'];
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const origin = `http://${req.headers.host}`;
    const html = (t, b) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(layout(lang, t, b));
    };
    if (u.pathname === '/robots.txt') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      return res.end(`User-agent: *\nSitemap: ${origin}/sitemap.xml\n`);
    }
    if (u.pathname === '/sitemap.xml') {
      res.writeHead(200, { 'content-type': 'application/xml' });
      const all = ['/', '/sobre', '/contato', '/produtos/', ...products.map((p) => `/produtos/${slug(p)}`), '/blog/', ...posts.map((p) => `/blog/${slug(p)}`)];
      return res.end(`<urlset>${all.map((p) => `<url><loc>${origin}${p}</loc></url>`).join('')}</urlset>`);
    }
    if (u.pathname === '/') {
      return html(
        en ? 'Example Studio · handmade ceramics' : 'Ateliê Exemplo · cerâmica feita à mão',
        `<div class="hero"><h1>${en ? 'Handmade ceramics for slow mornings' : 'Cerâmica feita à mão para manhãs sem pressa'}</h1><p>${en ? 'Small batches, fired in our studio.' : 'Lotes pequenos, queimados no nosso ateliê.'}</p></div>
         <div class="grid">${products.slice(0, 3).map((p, i) => `<a class="card" href="/produtos/${slug(p)}" style="color:inherit;text-decoration:none">${tile(colors[i])}<h3>${p}</h3><p>R$ ${(89 + i * 30).toFixed(2)}</p></a>`).join('')}</div>
         <section><h2>${en ? 'From the blog' : 'Do blog'}</h2>${posts.map((p) => `<p><a href="/blog/${slug(p)}">${p}</a></p>`).join('')}</section>
         <div class="grid">${[3, 4, 5].map((i) => `<div class="card">${tile(colors[i])}<h3>${en ? 'Workshop' : 'Oficina'} ${i - 2}</h3><p>${en ? 'Saturdays, 9 am.' : 'Sábados, 9h.'}</p></div>`).join('')}</div>`,
      );
    }
    if (u.pathname.startsWith('/produtos/')) {
      const name = products.find((p) => u.pathname.endsWith(slug(p))) || (en ? 'Shop' : 'Loja');
      return html(name, `<div class="hero" style="padding:60px 48px"><h1>${name}</h1></div><div class="grid">${colors.map((c, i) => `<div class="card">${tile(c)}<h3>${products[i % 4]}</h3><p>R$ ${(79 + i * 20).toFixed(2)}</p></div>`).join('')}</div>`);
    }
    if (u.pathname.startsWith('/blog/')) {
      const name = posts.find((p) => u.pathname.endsWith(slug(p))) || 'Blog';
      return html(name, `<section><h1>${name}</h1>${'<p>Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.</p>'.repeat(14)}</section><div class="grid">${tile(colors[1])}${tile(colors[2])}${tile(colors[3])}</div>`);
    }
    return html(u.pathname.slice(1) || 'Página', `<section><h1>${u.pathname.slice(1)}</h1>${'<p>Lorem ipsum dolor sit amet.</p>'.repeat(10)}</section>`);
  });
  return server;
}

async function shoot(lang) {
  const dir = path.join(OUT, lang === 'en' ? 'en' : 'pt-BR');
  fs.mkdirSync(dir, { recursive: true });
  const server = demoSite(lang === 'en' ? 'en' : 'pt-BR');
  // porta 80 para o endereço sair limpo nas imagens (se não der, qualquer porta)
  await new Promise((r) => {
    server.once('error', () => server.listen(0, '127.0.0.1', r));
    server.listen(80, '127.0.0.1', r);
  });
  const port = server.address().port;
  // .test é reservado para testes (RFC 2606): nenhum site real usa esse endereço
  const host = 'www.atelie-exemplo.test';
  const base = `http://${host}${port === 80 ? '' : `:${port}`}`;
  const env = await L.launch(L.variant(`loja-${lang}`, [`http://${host}/*`]), { lang, resolverRules: `MAP ${host} 127.0.0.1` });
  const T = lang === 'en'
    ? { sub: 'Capture subpages', find: 'Find subpages', done: /Done/, none: 'Deselect all', save: 'Save' }
    : { sub: 'Capturar subpáginas', find: 'Buscar subpáginas', done: /Pronto/, none: 'Desmarcar todas', save: 'Salvar' };
  try {
    const page = await env.ctx.newPage();
    await page.goto(`${base}/`);
    const before = new Set(env.ctx.pages().map((p) => p.url()));
    await L.clickAction(env, page);
    const app = await L.waitFor(() => env.ctx.pages().find((p) => p.url().includes('#/captura/') && !before.has(p.url())), { timeout: 90000 });
    await app.setViewportSize({ width: 1280, height: 800 });
    await app.waitForTimeout(800);
    await app.evaluate(() => window.scrollTo(0, 230));
    await app.waitForTimeout(400);
    await app.screenshot({ path: path.join(dir, '1-pagina-inteira.png') });

    await app.getByRole('link', { name: T.sub }).click();
    await app.getByRole('button', { name: T.find }).click();
    await L.waitFor(async () => T.done.test((await app.locator('.progress-text').textContent()) || ''), { timeout: 60000 });
    await app.evaluate(() => window.scrollTo(0, 360));
    await app.waitForTimeout(400);
    await app.screenshot({ path: path.join(dir, '2-subpaginas.png') });

    await app.locator('#wait').fill('0.5');
    await app.locator('.action-bar button.btn-primary').click();
    await app.waitForURL(/#\/lote\//);
    const id = app.url().split('#/lote/')[1];
    await L.waitFor(async () => (await L.readDb(app, id)).items.filter((i) => i.status === 'ok').length >= 4, { timeout: 120000 });
    await app.waitForTimeout(300);
    await app.screenshot({ path: path.join(dir, '3-lote-em-andamento.png') });
    await L.waitFor(async () => ['done', 'cancelled'].includes((await L.readDb(app, id)).batch.state), { timeout: 240000 });
    await app.waitForTimeout(1200);
    await app.evaluate(() => document.querySelector('#review-title')?.scrollIntoView());
    await app.waitForTimeout(800);
    await app.screenshot({ path: path.join(dir, '4-revisao-e-exportacao.png') });

    const { items } = await L.readDb(app, id);
    const target = items.find((i) => i.status === 'ok' && i.url.endsWith('/'));
    await app.goto(app.url().replace(/#.*/, `#/editor/${id}/${target.id}`));
    const overlay = app.locator('.editor-overlay');
    await overlay.waitFor();
    await app.waitForTimeout(800);
    const box = await overlay.boundingBox();
    const drag = async (x1, y1, x2, y2) => {
      await app.mouse.move(box.x + x1, box.y + y1);
      await app.mouse.down();
      await app.mouse.move(box.x + x2, box.y + y2, { steps: 6 });
      await app.mouse.up();
    };
    await drag(40, 150, 700, 330); // retângulo
    await app.keyboard.press('a');
    await drag(980, 420, 760, 300); // seta
    await app.keyboard.press('b');
    await drag(60, 440, 400, 520); // desfoque
    await app.keyboard.press('t');
    await app.mouse.click(box.x + 780, box.y + 440);
    await app.locator('.editor-text').fill(lang === 'en' ? 'New headline!' : 'Título novo!');
    await app.keyboard.press('Enter');
    await app.waitForTimeout(600);
    await app.screenshot({ path: path.join(dir, '5-editor.png') });

    // promo pequena 440 × 280
    const promo = await env.ctx.newPage();
    await promo.setViewportSize({ width: 440, height: 280 });
    const icon = fs.readFileSync(path.join(__dirname, '..', 'public', 'icons', 'icon-128.png')).toString('base64');
    const name = lang === 'en' ? 'Whole Page Shot' : 'Print Inteiro';
    const line = lang === 'en' ? 'Full-page screenshots of a page and its whole site' : 'Print da página inteira e das subpáginas do site';
    const fonts = path.join(__dirname, '..', 'public', 'fonts');
    const sora = fs.readFileSync(path.join(fonts, 'sora.woff2')).toString('base64');
    const inter = fs.readFileSync(path.join(fonts, 'inter.woff2')).toString('base64');
    await promo.setContent(`<!doctype html><html><head><style>
      @font-face{font-family:Sora;src:url(data:font/woff2;base64,${sora}) format('woff2');font-weight:100 900}
      @font-face{font-family:Inter;src:url(data:font/woff2;base64,${inter}) format('woff2');font-weight:100 900}
      body{margin:0;width:440px;height:280px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;
        background:#050B11;background-image:radial-gradient(ellipse 80% 70% at 15% 0%,rgba(0,240,255,.18),transparent 60%),radial-gradient(ellipse 80% 70% at 90% 100%,rgba(99,102,241,.22),transparent 60%);color:#F8FAFC;font-family:Inter}
      h1{font-family:Sora;font-size:34px;margin:0} p{margin:0 40px;text-align:center;color:#CBD5E1;font-size:15px}</style></head>
      <body><img src="data:image/png;base64,${icon}" width="96" height="96"><h1>${name}</h1><p>${line}</p></body></html>`);
    await promo.waitForTimeout(300);
    await promo.screenshot({ path: path.join(dir, 'promo-pequena-440x280.png') });
  } finally {
    await env.ctx.close();
    server.close();
  }
  console.log('imagens em', dir);
}

module.exports = { demoSite };

if (require.main === module) {
  (async () => {
    await shoot('pt-BR');
    await shoot('en');
  })().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
