// Gera as imagens da ficha da Chrome Web Store a partir da extensão rodando de verdade
// no Chromium (contra a página falsa dos testes, com dados inventados), no visual da
// A Nova Advocacia: 4 capturas 1280x800 e a imagem promocional 440x280, em pt-BR e
// em inglês (store/images/<idioma>/). As capturas mostram só o painel da extensão e o
// HTML exportado: nada da interface nem da marca do WhatsApp.
// Tamanhos: https://developer.chrome.com/docs/webstore/images
//   npm run build
//   CHROME_PATH=/caminho/do/chrome NODE_PATH=/pasta/node_modules node scripts/store-images.cjs
'use strict';

const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fflate = require('fflate');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'store', 'images');
const FIXTURE = fs.readFileSync(path.join(ROOT, 'tests', 'fixture', 'whatsapp-falso.html'), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// espera uma condição sobre o trabalho guardado em chrome.storage.session (lida pelo painel)
async function waitJob(panel, test, timeout) {
  const end = Date.now() + timeout;
  for (;;) {
    const job = await panel.evaluate(() => chrome.storage.session.get('job').then((d) => d.job || null));
    if (job && test(job)) return job;
    if (Date.now() > end) throw new Error('tempo esgotado esperando a exportação');
    await sleep(300);
  }
}

const COPY = {
  'pt-BR': {
    s1: ['Escolha as conversas e o formato', 'Busca, "selecionar todas", período, com mídias ou só o texto. HTML para ler offline, XLSX, JSON ou Markdown, ou vários de uma vez.'],
    s2: ['Acompanhe cada conversa', 'Qual está sendo lida, quantas faltam e o que deu errado. Cancelar entrega o que já foi feito.'],
    s3: ['Contatos de conversas e grupos', 'Números das conversas individuais e membros dos grupos, em XLSX, CSV, JSON ou VCF, sem repetidos.'],
    s4: ['Leia offline, no seu computador', 'Um .zip com uma pasta por conversa e as mídias ao lado. Nada é enviado para servidores.'],
    tagline: 'Backup em lote de conversas, mídias e contatos. Tudo local.',
    name: 'Backup de Chats para WA',
    overline: 'A Nova Advocacia',
  },
  en: {
    s1: ['Pick the chats and the format', 'Search, "select all", date range, with media or text only. HTML to read offline, XLSX, JSON or Markdown, or several at once.'],
    s2: ['Follow each chat', 'Which one is being read, how many are left and what went wrong. Cancelling keeps what is done.'],
    s3: ['Contacts from chats and groups', 'Numbers from individual chats and group members, as XLSX, CSV, JSON or VCF, with no duplicates.'],
    s4: ['Read offline, on your computer', 'One .zip with a folder per chat and the media next to it. Nothing is sent to any server.'],
    tagline: 'Batch backup of chats, media and contacts. All local.',
    name: 'Chat Backup for WA',
    overline: 'A Nova Advocacia',
  },
};

const b64 = (file) => fs.readFileSync(path.join(ROOT, file)).toString('base64');
const icon = `data:image/png;base64,${b64('public/icons/icon-128.png')}`;
const FONTS = `
  @font-face { font-family: 'Sora'; src: url(data:font/woff2;base64,${b64('public/fonts/sora.woff2')}) format('woff2'); font-weight: 100 900; }
  @font-face { font-family: 'Inter'; src: url(data:font/woff2;base64,${b64('public/fonts/inter.woff2')}) format('woff2'); font-weight: 100 900; }`;
const SPOTLIGHTS = `radial-gradient(ellipse 70% 60% at 15% 0%, rgba(0,240,255,.10) 0%, transparent 60%),
  radial-gradient(ellipse 70% 60% at 90% 100%, rgba(99,102,241,.12) 0%, transparent 60%)`;

function frameHtml(image, [title, text], overline) {
  return `<!doctype html><html><head><style>${FONTS}
    body{margin:0;width:1280px;height:800px;display:flex;align-items:center;gap:70px;padding:0 90px;box-sizing:border-box;
      font-family:Inter,sans-serif;background-color:#050B11;background-image:${SPOTLIGHTS};color:#F8FAFC}
    .txt{flex:1}
    .over{display:flex;align-items:center;gap:10px;margin-bottom:22px;font-family:Sora;font-weight:300;font-size:15px;letter-spacing:.18em;text-transform:uppercase;color:#94A3B8}
    .dot{width:8px;height:8px;border-radius:50%;background:#00F0FF;box-shadow:0 0 10px rgba(0,240,255,.8),0 0 24px rgba(0,240,255,.4)}
    h1{font-family:Sora;font-size:50px;line-height:1.08;letter-spacing:-.02em;margin:0 0 22px}
    h1 span{background:linear-gradient(90deg,#00F0FF,#6366F1);-webkit-background-clip:text;background-clip:text;color:transparent}
    p{font-size:22px;line-height:1.5;margin:0;color:#CBD5E1;max-width:33rem}
    .logo{width:72px;height:72px;margin-bottom:24px;filter:drop-shadow(0 0 22px rgba(0,240,255,.35))}
    .shot{border-radius:18px;max-height:720px;max-width:560px;border:1px solid rgba(0,240,255,.25);box-shadow:0 0 40px rgba(0,240,255,.15),0 30px 80px rgba(0,0,0,.6)}
  </style></head><body><div class="txt"><img class="logo" src="${icon}">
  <div class="over"><span class="dot"></span>${overline}</div>
  <h1>${title.replace(/^(\S+)/, '<span>$1</span>')}</h1><p>${text}</p></div>
  <img class="shot" src="data:image/png;base64,${image.toString('base64')}"></body></html>`;
}

function promoHtml(name, tagline, overline) {
  return `<!doctype html><html><head><style>${FONTS}
    body{margin:0;width:440px;height:280px;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:11px;
      font-family:Inter,sans-serif;background-color:#050B11;background-image:${SPOTLIGHTS};color:#F8FAFC;text-align:center;border:1px solid rgba(0,240,255,.25)}
    img{width:76px;height:76px;filter:drop-shadow(0 0 18px rgba(0,240,255,.35))}
    h1{margin:0;font-family:Sora;font-size:29px;letter-spacing:-.02em}
    .over{font-family:Sora;font-weight:300;font-size:10px;letter-spacing:.2em;text-transform:uppercase;color:#94A3B8}
    p{margin:0 28px;font-size:15px;line-height:1.35;color:#CBD5E1}
  </style></head><body><img src="${icon}"><h1>${name}</h1><p>${tagline}</p><div class="over">${overline}</div></body></html>`;
}

async function run(lang) {
  const ext = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-img-'));
  fs.cpSync(path.join(ROOT, 'dist'), ext, { recursive: true });
  const downloads = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-img-dl-'));
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'bc-imgp-')), {
    headless: true,
    executablePath: process.env.CHROME_PATH || undefined,
    acceptDownloads: true,
    downloadsPath: downloads,
    locale: lang,
    viewport: { width: 1280, height: 1000 },
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-sandbox', `--lang=${lang}`],
  });
  await ctx.route('https://web.whatsapp.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: FIXTURE }));
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  const id = new URL(sw.url()).host;
  const dir = path.join(OUT, lang);
  fs.mkdirSync(dir, { recursive: true });

  const wa = await ctx.newPage();
  await wa.goto('https://web.whatsapp.com/');
  await wa.waitForFunction(() => window.__fixture && window.__fixture.ready);
  const panel = await ctx.newPage();
  await panel.setViewportSize({ width: 400, height: 900 });
  await panel.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`);
  await panel.waitForFunction(() => document.querySelectorAll('.chat-row').length > 30, null, { timeout: 30000 });
  await panel.evaluate(() => document.fonts.ready);
  const pick = async (titles) => {
    for (const t of titles) await panel.locator('.chat-row').filter({ has: panel.locator(`.chat-name[title="${t}"]`) }).first().locator('input').check();
  };
  const shotPanel = async () => {
    await panel.evaluate(() => document.activeElement && document.activeElement.blur());
    return panel.screenshot({ fullPage: false });
  };

  // 1. conversas e opções
  await pick(['Ana Souza', 'Família Silva', 'Condomínio Jardim']);
  await panel.click('[data-format="xlsx"]');
  await panel.evaluate(() => document.querySelector('#chat-list').scrollTo(0, 0));
  const shot1 = await shotPanel();

  // 2. progresso (conversa grande em andamento)
  await panel.locator('#select-all').uncheck().catch(() => {});
  await panel.evaluate(() => { document.querySelectorAll('#chat-list input:checked').forEach((i) => i.click()); });
  await pick(['Ana Souza', 'Família Silva', 'Arquivo Morto', 'Condomínio Jardim']);
  await wa.bringToFront();
  await panel.click('#btn-export');
  await waitJob(panel, (job) => job.current && job.current.title === 'Arquivo Morto' && job.current.read > 120, 120000);
  const shot2 = await shotPanel();
  await panel.click('#btn-cancel');
  await panel.click('#cancel-ok');
  const finished = await waitJob(panel, (job) => job.state === 'done' && job.output && job.output.state === 'saved', 60000);

  // 4. HTML exportado (da exportação acima): conversa do grupo
  const item = await sw.evaluate((did) => chrome.downloads.search({ id: did }).then((r) => r[0]), finished.output.downloadId);
  const files = fflate.unzipSync(new Uint8Array(fs.readFileSync(item.filename)));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-img-html-'));
  for (const [name, data] of Object.entries(files)) {
    const target = path.join(tmp, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
  }
  const chatsDir = lang === 'en' ? 'chats' : 'conversas';
  const htmlName = lang === 'en' ? 'chat.html' : 'conversa.html';
  const viewer = await ctx.newPage();
  await viewer.setViewportSize({ width: 560, height: 720 });
  await viewer.goto(`file://${path.join(tmp, chatsDir, 'Ana Souza', htmlName)}`);
  await viewer.evaluate(() => {
    const img = document.querySelector('.m img');
    if (img) img.scrollIntoView({ block: 'center' });
  });
  await sleep(500);
  const shot4 = await viewer.screenshot();

  // 3. contatos
  await panel.click('#btn-new');
  await panel.waitForFunction(() => document.querySelectorAll('.chat-row').length > 30, null, { timeout: 30000 });
  await panel.evaluate(() => document.querySelectorAll('#chat-list input:checked').forEach((i) => i.click()));
  await panel.click('#tab-contacts');
  for (const f of ['csv', 'vcf']) await panel.click(`[data-cformat="${f}"]`);
  await pick(['Ana Souza', '+55 11 91234-5678', 'Família Silva', 'Condomínio Jardim']);
  await panel.evaluate(() => document.querySelector('#chat-list').scrollTo(0, 0));
  const shot3 = await shotPanel();

  const frame = await ctx.newPage();
  await frame.setViewportSize({ width: 1280, height: 800 });
  const shots = [[shot1, 's1', '1-conversas-e-formatos'], [shot2, 's2', '2-progresso'], [shot3, 's3', '3-contatos'], [shot4, 's4', '4-html-offline']];
  for (const [img, key, name] of shots) {
    await frame.setContent(frameHtml(img, COPY[lang][key], COPY[lang].overline));
    await frame.evaluate(() => document.fonts.ready);
    await frame.screenshot({ path: path.join(dir, `${name}.png`) });
  }
  const promo = await ctx.newPage();
  await promo.setViewportSize({ width: 440, height: 280 });
  await promo.setContent(promoHtml(COPY[lang].name, COPY[lang].tagline, COPY[lang].overline));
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
