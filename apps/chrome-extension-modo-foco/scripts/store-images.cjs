// Gera as imagens da ficha da Chrome Web Store a partir da extensão rodando de
// verdade no Chromium: 3 capturas 1280x800 e a imagem promocional pequena 440x280,
// em pt-BR e em inglês (store/images/<idioma>/).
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
    s1: ['Escolha os sites e o tempo', 'Cole o endereço, escolha 25, 50 ou 90 minutos (ou até 12 horas) e confirme.'],
    s2: ['Depois de iniciado, não tem volta', 'Sem cancelar, pausar ou encurtar. Só dá para adicionar sites e prolongar.'],
    tagline: 'Bloqueie distrações por um tempo. Sem volta.',
  },
  en: {
    s1: ['Pick the sites and the time', 'Paste an address, pick 25, 50 or 90 minutes (up to 12 hours) and confirm.'],
    s2: ['Once started, there is no going back', 'No cancel, pause or shorten. You can only add sites and extend.'],
    tagline: 'Block distractions for a set time. No way back.',
  },
};

function testCopy() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'modo-foco-img-'));
  for (const item of ['manifest.json', '_locales', 'icons', 'src']) {
    fs.cpSync(path.join(SRC, item), path.join(dir, item), { recursive: true });
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  manifest.host_permissions = ['*://*/*'];
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return dir;
}

const icon = `data:image/png;base64,${fs.readFileSync(path.join(SRC, 'icons', 'icon-128.png')).toString('base64')}`;

function frameHtml(image, [title, text]) {
  return `<!doctype html><html><head><style>
    body{margin:0;width:1280px;height:800px;display:flex;align-items:center;gap:72px;padding:0 96px;box-sizing:border-box;
      font-family:Inter,system-ui,sans-serif;background:linear-gradient(135deg,#e3f1ef,#f7faf9 60%);color:#17201d}
    .txt{flex:1} h1{font-size:52px;line-height:1.1;margin:0 0 20px;color:#0f5f59} p{font-size:24px;line-height:1.45;margin:0;color:#33413c}
    .shot{border-radius:18px;box-shadow:0 24px 60px rgb(15 95 89/25%);max-height:700px;border:1px solid #c9d3cf}
    .logo{width:72px;height:72px;margin-bottom:24px}
  </style></head><body><div class="txt"><img class="logo" src="${icon}"><h1>${title}</h1><p>${text}</p></div>
  <img class="shot" src="data:image/png;base64,${image.toString('base64')}"></body></html>`;
}

function promoHtml(name, tagline) {
  return `<!doctype html><html><head><style>
    body{margin:0;width:440px;height:280px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;
      font-family:Inter,system-ui,sans-serif;background:#0f5f59;color:#fff;text-align:center}
    img{width:84px;height:84px} h1{margin:0;font-size:34px} p{margin:0 28px;font-size:17px;line-height:1.35;color:#e3f1ef}
  </style></head><body><img src="${icon}"><h1>${name}</h1><p>${tagline}</p></body></html>`;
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
  await popup.setViewportSize({ width: 360, height: 700 });
  await popup.goto(`chrome-extension://${id}/src/popup.html`);
  await popup.evaluate(async () => {
    for (const site of ['web.whatsapp.com', 'instagram.com', 'youtube.com']) await chrome.runtime.sendMessage({ type: 'addSite', site });
  });
  await popup.reload();
  await sleep(500);
  await popup.click('[data-minutes="50"]');
  await popup.evaluate(() => document.activeElement.blur());
  const shot1 = await popup.locator('body').screenshot();

  await popup.evaluate(() => chrome.runtime.sendMessage({ type: 'start', minutes: 50 }));
  await popup.reload();
  await sleep(1200);
  await popup.evaluate(() => document.activeElement && document.activeElement.blur());
  const shot2 = await popup.locator('body').screenshot();

  const frame = await ctx.newPage();
  await frame.setViewportSize({ width: 1280, height: 800 });
  await frame.setContent(frameHtml(shot1, COPY[lang].s1));
  await frame.screenshot({ path: path.join(dir, '1-sites-e-tempo.png') });
  await frame.setContent(frameHtml(shot2, COPY[lang].s2));
  await frame.screenshot({ path: path.join(dir, '2-foco-em-andamento.png') });

  const blocked = await ctx.newPage();
  await blocked.setViewportSize({ width: 1280, height: 800 });
  await blocked.goto('https://www.instagram.com/').catch(() => {});
  await sleep(1500);
  await blocked.screenshot({ path: path.join(dir, '3-pagina-de-bloqueio.png') });

  const name = lang === 'en' ? 'Focus Mode' : 'Modo Foco';
  const promo = await ctx.newPage();
  await promo.setViewportSize({ width: 440, height: 280 });
  await promo.setContent(promoHtml(name, COPY[lang].tagline));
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
