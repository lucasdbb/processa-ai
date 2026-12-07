// Gera as imagens da ficha da Chrome Web Store a partir da extensão rodando de
// verdade no Chromium, no visual da A Nova Advocacia: 3 capturas 1280x800 e a
// imagem promocional pequena 440x280, em pt-BR e em inglês (store/images/<idioma>/).
// Tamanhos: https://developer.chrome.com/docs/webstore/images
//   CHROME_PATH=/caminho/do/chrome NODE_PATH=/pasta/node_modules node scripts/store-images.cjs
'use strict';

const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');

const SRC = path.resolve(__dirname, '..');
const OUT = path.join(SRC, 'store', 'images');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const COPY = {
  'pt-BR': {
    s1: ['Escolha os sites e o tempo', 'Um clique nas sugestões ou cole o endereço. De 1 minuto a 12 horas, vendo o horário de término antes de começar.'],
    s2: ['Depois de iniciado, não tem volta', 'Sem cancelar, pausar ou encurtar. Só dá para adicionar sites e prolongar.'],
    tagline: 'Bloqueie distrações por um tempo. Sem volta.',
    overline: 'A Nova Advocacia',
  },
  en: {
    s1: ['Pick the sites and the time', 'One click on a suggestion or paste an address. From 1 minute to 12 hours, seeing the end time before you start.'],
    s2: ['Once started, there is no going back', 'No cancel, pause or shorten. You can only add sites and extend.'],
    tagline: 'Block distractions for a set time. No way back.',
    overline: 'A Nova Advocacia',
  },
};

function testCopy() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'modo-foco-img-'));
  for (const item of ['manifest.json', '_locales', 'icons', 'fonts', 'src']) {
    fs.cpSync(path.join(SRC, item), path.join(dir, item), { recursive: true });
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  manifest.host_permissions = ['*://*/*'];
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return dir;
}

const b64 = (file) => fs.readFileSync(path.join(SRC, file)).toString('base64');
const icon = `data:image/png;base64,${b64('icons/icon-128.png')}`;
const FONTS = `
  @font-face { font-family: 'Sora'; src: url(data:font/woff2;base64,${b64('fonts/sora.woff2')}) format('woff2'); font-weight: 100 900; }
  @font-face { font-family: 'Inter'; src: url(data:font/woff2;base64,${b64('fonts/inter.woff2')}) format('woff2'); font-weight: 100 900; }`;
const SPOTLIGHTS = `radial-gradient(ellipse 70% 60% at 15% 0%, rgba(0,240,255,.10) 0%, transparent 60%),
  radial-gradient(ellipse 70% 60% at 90% 100%, rgba(99,102,241,.12) 0%, transparent 60%)`;

function frameHtml(image, [title, text], overline) {
  return `<!doctype html><html><head><style>${FONTS}
    body{margin:0;width:1280px;height:800px;display:flex;align-items:center;gap:80px;padding:0 100px;box-sizing:border-box;
      font-family:Inter,sans-serif;background-color:#050B11;background-image:${SPOTLIGHTS};color:#F8FAFC}
    .txt{flex:1}
    .over{display:flex;align-items:center;gap:10px;margin-bottom:22px;font-family:Sora;font-weight:300;font-size:15px;letter-spacing:.18em;text-transform:uppercase;color:#94A3B8}
    .dot{width:8px;height:8px;border-radius:50%;background:#00F0FF;box-shadow:0 0 10px rgba(0,240,255,.8),0 0 24px rgba(0,240,255,.4)}
    h1{font-family:Sora;font-size:54px;line-height:1.08;letter-spacing:-.02em;margin:0 0 22px}
    h1 span{background:linear-gradient(90deg,#00F0FF,#6366F1);-webkit-background-clip:text;background-clip:text;color:transparent}
    p{font-size:23px;line-height:1.5;margin:0;color:#CBD5E1;max-width:34rem}
    .logo{width:76px;height:76px;margin-bottom:26px;filter:drop-shadow(0 0 22px rgba(0,240,255,.35))}
    .shot{border-radius:20px;max-height:700px;border:1px solid rgba(0,240,255,.25);box-shadow:0 0 40px rgba(0,240,255,.15),0 30px 80px rgba(0,0,0,.6)}
  </style></head><body><div class="txt"><img class="logo" src="${icon}">
  <div class="over"><span class="dot"></span>${overline}</div>
  <h1>${title.replace(/^(\S+)/, '<span>$1</span>')}</h1><p>${text}</p></div>
  <img class="shot" src="data:image/png;base64,${image.toString('base64')}"></body></html>`;
}

function promoHtml(name, tagline, overline) {
  return `<!doctype html><html><head><style>${FONTS}
    body{margin:0;width:440px;height:280px;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;
      font-family:Inter,sans-serif;background-color:#050B11;background-image:${SPOTLIGHTS};color:#F8FAFC;text-align:center;
      border:1px solid rgba(0,240,255,.25)}
    img{width:80px;height:80px;filter:drop-shadow(0 0 18px rgba(0,240,255,.35))}
    h1{margin:0;font-family:Sora;font-size:34px;letter-spacing:-.02em}
    .over{font-family:Sora;font-weight:300;font-size:10px;letter-spacing:.2em;text-transform:uppercase;color:#94A3B8}
    p{margin:0 30px;font-size:16px;line-height:1.35;color:#CBD5E1}
  </style></head><body><img src="${icon}"><h1>${name}</h1><p>${tagline}</p><div class="over">${overline}</div></body></html>`;
}

async function run(lang) {
  const ext = testCopy();
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'modo-foco-imgp-')), {
    headless: true,
    executablePath: process.env.CHROME_PATH || undefined,
    locale: lang,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-sandbox', `--lang=${lang}`],
  });
  await ctx.route(/^https?:\/\//, (r) => r.fulfill({ contentType: 'text/html', body: '<h1>site</h1>' }));
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  const id = new URL(sw.url()).host;
  const dir = path.join(OUT, lang);
  fs.mkdirSync(dir, { recursive: true });

  const popup = await ctx.newPage();
  await popup.setViewportSize({ width: 360, height: 600 });
  await popup.goto(`chrome-extension://${id}/src/popup.html`);
  await popup.evaluate(async () => {
    for (const site of ['web.whatsapp.com', 'instagram.com']) await chrome.runtime.sendMessage({ type: 'addSite', site });
  });
  await popup.reload();
  await sleep(600);
  await popup.click('[data-minutes="50"]');
  await popup.evaluate(() => document.activeElement.blur());
  const shot1 = await popup.locator('body').screenshot();

  await popup.evaluate(async () => {
    await chrome.runtime.sendMessage({ type: 'addSite', site: 'youtube.com' });
    await chrome.runtime.sendMessage({ type: 'start', minutes: 50 });
    const { focus } = await chrome.storage.local.get('focus');
    await chrome.storage.local.set({ focus: { ...focus, attempts: { 'instagram.com': 2, 'youtube.com': 1 } } });
  });
  await popup.reload();
  await sleep(1500);
  await popup.evaluate(() => document.activeElement && document.activeElement.blur());
  const shot2 = await popup.locator('body').screenshot();

  const frame = await ctx.newPage();
  await frame.setViewportSize({ width: 1280, height: 800 });
  await frame.setContent(frameHtml(shot1, COPY[lang].s1, COPY[lang].overline));
  await frame.evaluate(() => document.fonts.ready);
  await frame.screenshot({ path: path.join(dir, '1-sites-e-tempo.png') });
  await frame.setContent(frameHtml(shot2, COPY[lang].s2, COPY[lang].overline));
  await frame.evaluate(() => document.fonts.ready);
  await frame.screenshot({ path: path.join(dir, '2-foco-em-andamento.png') });

  const blocked = await ctx.newPage();
  await blocked.setViewportSize({ width: 1280, height: 800 });
  await blocked.goto('https://www.instagram.com/').catch(() => {});
  await sleep(1800);
  await blocked.evaluate(() => {
    // frase fixa nas imagens da loja (na página real ela varia a cada visita)
    document.getElementById('tip').textContent = chrome.i18n.getMessage('blockedTip1');
  });
  await blocked.screenshot({ path: path.join(dir, '3-pagina-de-bloqueio.png') });

  const name = lang === 'en' ? 'Focus Mode' : 'Modo Foco';
  const promo = await ctx.newPage();
  await promo.setViewportSize({ width: 440, height: 280 });
  await promo.setContent(promoHtml(name, COPY[lang].tagline, COPY[lang].overline));
  await promo.evaluate(() => document.fonts.ready);
  await promo.screenshot({ path: path.join(dir, 'promo-pequena-440x280.png') });
  await ctx.close();
  console.log(`${lang}: imagens em ${dir}`);
}

(async () => {
  await run('pt-BR');
  await run('en');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
