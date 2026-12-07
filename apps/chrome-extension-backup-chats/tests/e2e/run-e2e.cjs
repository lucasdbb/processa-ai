// Teste de ponta a ponta no Chrome de verdade: carrega a extensão (dist/), serve a
// página falsa (tests/fixture/whatsapp-falso.html) no endereço do WhatsApp Web e usa
// o painel lateral como uma pessoa. Confere o .zip que o Chrome salva.
// Esta suíte cobre a LEITURA PELA TELA (modo de reserva): a página falsa vem sem os
// dados internos (?sem-dados-internos=1). Os dados internos: run-e2e-dados.cjs.
//   npm run build
//   CHROME_PATH=/caminho/do/chrome NODE_PATH=/pasta/com/playwright/node_modules node tests/e2e/run-e2e.cjs
// ONLY=lista,conversas,grande,periodo,cancelar,aba,quebrado,contatos roda só uma parte.
'use strict';

const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fflate = require('fflate');
const XLSX = require('xlsx');

const ROOT = path.resolve(__dirname, '..', '..');
const DIST = path.join(ROOT, 'dist');
const FIXTURE = fs.readFileSync(path.join(ROOT, 'tests', 'fixture', 'whatsapp-falso.html'), 'utf8');
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const want = (part) => !ONLY.length || ONLY.includes(part);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok) });
  const d = detail === '' ? '' : `  — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${d.length > 260 ? `${d.slice(0, 260)}…` : d}`);
}

async function waitFor(fn, timeout = 10000, every = 200) {
  const end = Date.now() + timeout;
  for (;;) {
    const v = await fn().catch(() => null);
    if (v) return v;
    if (Date.now() > end) return null;
    await sleep(every);
  }
}

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const daysAgo = (n, h = 0, m = 0) => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - n, h, m);
};

(async () => {
  const ext = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-chats-ext-'));
  fs.cpSync(DIST, ext, { recursive: true });
  const downloads = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-chats-dl-'));
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'backup-chats-prof-')), {
    headless: true,
    executablePath: process.env.CHROME_PATH || undefined,
    acceptDownloads: true,
    downloadsPath: downloads,
    locale: 'pt-BR',
    viewport: { width: 1280, height: 1000 },
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-sandbox', '--lang=pt-BR'],
  });
  await ctx.route('https://web.whatsapp.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: FIXTURE }));
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  const extId = new URL(sw.url()).host;
  const consoleErrors = [];
  const ver = await sw.evaluate(() => chrome.runtime.getManifest().version);
  console.log(`extensão ${extId} v${ver} · Chrome ${ctx.browser() ? ctx.browser().version() : ''}`);

  async function openPanel() {
    const p = await ctx.newPage();
    p.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(`${m.text()}`); });
    p.on('pageerror', (e) => consoleErrors.push(String(e)));
    await p.setViewportSize({ width: 400, height: 1000 });
    await p.goto(`chrome-extension://${extId}/sidepanel/sidepanel.html`);
    return p;
  }
  // esta suíte testa a leitura pela TELA: a página falsa vem sem os dados internos
  // (a leitura pelos dados internos é testada em run-e2e-dados.cjs)
  async function openWa(query = '') {
    const p = await ctx.newPage();
    const q = query ? `${query}&sem-dados-internos=1` : '?sem-dados-internos=1';
    await p.goto(`https://web.whatsapp.com/${q}`);
    await p.waitForFunction(() => window.__fixture && (window.__fixture.ready || document.querySelector('[data-testid="link-device-qr-code"]')), null, { timeout: 15000 });
    return p;
  }
  const jobOf = (panel) => panel.evaluate(() => chrome.storage.session.get('job').then((d) => d.job || null));
  async function waitJobEnd(panel, timeout) {
    return waitFor(async () => {
      const j = await jobOf(panel);
      return j && j.state === 'done' && (j.empty || (j.output && j.output.state !== 'saving')) ? j : null;
    }, timeout, 500);
  }
  async function zipOf(job) {
    const item = await sw.evaluate((id) => chrome.downloads.search({ id }).then((r) => r[0] || null), job.output.downloadId);
    let file = item && item.filename && fs.existsSync(item.filename) ? item.filename : null;
    if (!file) {
      const files = fs.readdirSync(downloads).map((f) => path.join(downloads, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
      file = files[0];
    }
    return { item, files: fflate.unzipSync(new Uint8Array(fs.readFileSync(file))) };
  }
  const text = (files, name) => (files[name] ? fflate.strFromU8(files[name]) : '');
  async function selectChats(panel, names) {
    for (const n of names) {
      const [title, nth] = Array.isArray(n) ? n : [n, 0];
      const row = panel.locator('.chat-row').filter({ has: panel.locator(`.chat-name[title="${title}"]`) }).nth(nth);
      await row.locator('input').check();
    }
  }
  async function setFormats(panel, attr, wanted) {
    for (const b of await panel.locator(`[${attr}]`).all()) {
      const value = await b.getAttribute(attr);
      const on = (await b.getAttribute('aria-pressed')) === 'true';
      if (wanted.includes(value) && !on) await b.click();
    }
    for (const b of await panel.locator(`[${attr}]`).all()) {
      const value = await b.getAttribute(attr);
      const on = (await b.getAttribute('aria-pressed')) === 'true';
      if (!wanted.includes(value) && on) await b.click();
    }
  }
  async function newExport(panel) {
    await panel.click('#btn-new');
    await panel.waitForSelector('#form-view:not([hidden])', { timeout: 20000 });
    await panel.waitForFunction(() => document.querySelectorAll('.chat-row').length > 30, null, { timeout: 30000 });
    // cada parte do teste começa sem nada marcado (a seleção fica entre exportações)
    await panel.evaluate(() => document.querySelectorAll('#chat-list input:checked').forEach((i) => i.click()));
  }
  const reportChat = (files, title) => JSON.parse(text(files, 'relatorio.json')).chats.find((c) => c.title === title);
  async function closeOthers(keep) {
    for (const p of ctx.pages()) if (!keep.includes(p)) await p.close();
  }

  // ── 1. Estados da aba e lista ──
  let panel = await openPanel();
  if (want('lista')) {
    await panel.waitForSelector('#state-card:not([hidden])');
    check('sem aba do WhatsApp: pede para abrir', (await panel.textContent('#state-title')) === 'Abra o WhatsApp Web', await panel.textContent('#state-title'));
    const look = await panel.evaluate(async () => {
      await document.fonts.ready;
      return {
        bg: getComputedStyle(document.body).backgroundColor,
        sora: document.fonts.check('600 16px Sora'),
        inter: document.fonts.check('16px Inter'),
        title: getComputedStyle(document.querySelector('.brand-title')).fontFamily,
        sub: document.querySelector('.brand-sub').textContent,
      };
    });
    check('design system ANA: fundo Deep Space, Sora e Inter, assinatura', look.bg === 'rgb(5, 11, 17)' && look.sora && look.inter && /Sora/.test(look.title) && look.sub === 'A Nova Advocacia', look);
    check('aviso de independência no rodapé', /sem vínculo com o WhatsApp ou com a Meta/.test(await panel.textContent('.panel-footer')));

    let wa = await openWa('?estado=qr');
    await panel.evaluate(() => document.getElementById('btn-refresh').click());
    const qr = await waitFor(async () => (await panel.textContent('#state-title')) === 'Entre no WhatsApp Web', 10000);
    check('WhatsApp sem login: pede o QR code', qr, await panel.textContent('#state-title'));
    await wa.close();

    wa = await openWa('?quebrar=itens');
    await panel.reload();
    const broken = await waitFor(async () => (await panel.textContent('#state-title')) === 'O WhatsApp Web mudou', 15000);
    check('lista com seletor quebrado de propósito: aviso "O WhatsApp Web mudou"', broken, await panel.textContent('#state-card'));
    check('aviso diz qual parte não foi reconhecida', /itens-da-lista/.test(await panel.textContent('#state-detail')), await panel.textContent('#state-detail'));
    check('com a interface mudada, o formulário de exportação fica escondido', await panel.isHidden('#form-view'));
    await wa.close();
  }

  let wa = await openWa();
  await panel.reload();
  const listed = await waitFor(async () => (await panel.locator('.chat-row').count()) >= 44, 30000);
  if (want('lista')) {
    check('lista completa lida rolando a lista virtual (44 conversas)', listed, await panel.locator('.chat-row').count());
    const unread = panel.locator('.chat-row').filter({ has: panel.locator('.chat-name[title="Grupo Não Lido"]') });
    check('conversa não lida: caixa desativada e selo "não lida"', (await unread.locator('input').isDisabled()) && /não lida/.test(await unread.textContent()));
    check('explica por que a não lida fica bloqueada', /1 conversa tem mensagens não lidas e fica bloqueada: abri-la marcaria as mensagens como lidas/.test(await panel.textContent('#unread-note')), await panel.textContent('#unread-note'));
    check('dois contatos com o mesmo nome aparecem separados', (await panel.locator('.chat-name[title="Carlos"]').count()) === 2);
    check('grupo reconhecido na lista (ícone)', (await panel.locator('.chat-row').filter({ has: panel.locator('.chat-name[title="Família Silva"]') }).locator('.kind-icon').count()) === 1);
    await panel.fill('#search', 'famil');
    check('busca filtra a lista (sem acento)', (await panel.locator('.chat-row').count()) === 1);
    await panel.fill('#search', '');
    await panel.check('#select-all');
    const all = await panel.textContent('#selected-count');
    check('selecionar todas não inclui a não lida', all === '43 de 44', all);
    await panel.uncheck('#select-all');
    const shortcut = await sw.evaluate(() => chrome.commands.getAll().then((c) => c.find((x) => x.name === '_execute_action')));
    check('atalho Alt+Shift+E registrado', shortcut && shortcut.shortcut === 'Alt+Shift+E', shortcut);
    check('rodapé mostra o atalho', /Atalho: Alt\+Shift\+E/.test(await panel.textContent('#shortcut')), await panel.textContent('#shortcut'));
    // teclado: setas trocam a aba; foco visível
    await panel.focus('#tab-chats');
    await panel.keyboard.press('ArrowRight');
    check('teclado: seta para a direita abre a aba Contatos', (await panel.getAttribute('#tab-contacts', 'aria-selected')) === 'true');
    await panel.keyboard.press('ArrowLeft');
    const outline = await panel.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
    check('teclado: foco visível (contorno)', outline === 'solid', outline);
    const unlabeled = await panel.evaluate(() => [...document.querySelectorAll('input, select, button')].filter((el) => {
      if (el.closest('[hidden]') || el.type === 'hidden') return false;
      const id = el.id;
      const label = id && document.querySelector(`label[for="${id}"]`);
      return !(el.getAttribute('aria-label') || el.closest('label') || label || (el.textContent || '').trim());
    }).map((el) => el.id || el.outerHTML.slice(0, 60)));
    check('todo campo e botão visível tem nome acessível', unlabeled.length === 0, unlabeled);
  }

  // ── 2. Exportar conversas com mídias ──
  if (want('conversas')) {
    await selectChats(panel, ['Ana Souza', '+55 11 91234-5678', 'Família Silva', ['Carlos', 1], 'José Lima']);
    await setFormats(panel, 'data-format', ['html', 'xlsx', 'json']);
    await panel.selectOption('#pace', 'rapido');
    check('botão diz quantas conversas', (await panel.textContent('#btn-export-label')) === 'Exportar 5 conversas', await panel.textContent('#btn-export-label'));
    await wa.bringToFront();
    await panel.click('#btn-export');
    await panel.waitForSelector('#job-view:not([hidden])', { timeout: 10000 });
    check('progresso aparece no painel', /Exportando conversas/.test(await panel.textContent('#job-overline')));
    const banner = await waitFor(() => wa.evaluate(() => Boolean(document.querySelector('[data-backup-chats="banner"]'))), 10000);
    check('aviso "mantenha esta aba aberta" na aba do WhatsApp', banner);
    const job = await waitJobEnd(panel, 180000);
    check('exportação termina e o .zip é salvo pelo chrome.downloads', job && job.endReason === 'done' && job.output.state === 'saved', job && job.output);
    check('painel mostra "Exportação concluída"', (await panel.textContent('#job-title')) === 'Exportação concluída', await panel.textContent('#job-title'));
    check('nome do arquivo', job && /^backup-chats-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}\.zip$/.test(job.output.filename), job && job.output.filename);
    const { item, files } = await zipOf(job);
    check('download concluído (chrome.downloads.search)', item && item.state === 'complete', item && { state: item.state, mime: item.mime });
    const names = Object.keys(files).sort();
    const fx = await wa.evaluate(() => window.__fixture);
    check('uma pasta por conversa + relatório + LEIA-ME', ['LEIA-ME.txt', 'relatorio.txt', 'relatorio.json', 'conversas/Ana Souza/conversa.html', 'conversas/Ana Souza/conversa.json', 'conversas/Ana Souza/conversa.xlsx',
      'conversas/+55 11 91234-5678/conversa.json', 'conversas/Família Silva/conversa.json', 'conversas/Carlos/conversa.json'].every((n) => names.includes(n)), names.filter((n) => !n.includes('/midias/')));
    const media = names.filter((n) => n.startsWith('conversas/Ana Souza/midias/'));
    const sizes = media.map((n) => files[n].length).sort((a, b) => a - b);
    const expected = [fx.mediaSizes.img1, fx.mediaSizes.img2, fx.mediaSizes.sticker1].sort((a, b) => a - b);
    check('mídias salvas na pasta da conversa, byte a byte (2 imagens e 1 figurinha)', JSON.stringify(sizes) === JSON.stringify(expected), { media, sizes, expected });
    check('figurinha em .webp, imagens em .jpg e .png', media.some((n) => /figurinha-\d{4}\.webp$/.test(n)) && media.some((n) => /imagem-\d{4}\.png$/.test(n)) && media.some((n) => /imagem-\d{4}\.jpg$/.test(n)), media);
    const ana = JSON.parse(text(files, 'conversas/Ana Souza/conversa.json'));
    const msgs = ana.messages;
    check('todas as mensagens da conversa (16 + 1 aviso)', msgs.length === 17, msgs.length);
    check('conversa individual reconhecida (sem nomes de autor nas recebidas)', ana.chat.kind === 'individual', ana.chat.kind);
    check('ordem cronológica', msgs.every((m, i) => i === 0 || !m.timestamp || !msgs[i - 1].timestamp || m.timestamp >= msgs[i - 1].timestamp));
    const first = msgs.find((m) => m.text === 'Bom dia! Tudo certo para a reunião?');
    const exp = daysAgo(9, 9, 0);
    check('data e hora pela data-pre-plain-text', first && first.timestamp.startsWith(`${ymd(exp)}T09:00`), first && first.timestamp);
    const photo = msgs.find((m) => m.type === 'image' && m.text === '');
    const photoDay = daysAgo(1, 18, 31);
    check('mídia sem data no balão pega o dia do separador ("ONTEM") e a hora da tela', photo && photo.timestamp && photo.timestamp.startsWith(`${ymd(photoDay)}T18:31`), photo && photo.timestamp);
    check('emoji da tela vira o caractere', msgs.some((m) => m.text === 'Tudo certo 😀 até amanhã.'));
    check('enviadas por você reconhecidas (formato de nov/2026)', msgs.filter((m) => m.from_me).length === 4, msgs.filter((m) => m.from_me).map((m) => m.text || m.type));
    check('"Ler mais" expandido: texto longo completo', msgs.some((m) => m.text.endsWith('FIM DO TEXTO') && m.text.length > 400));
    check('resposta guarda o texto citado', msgs.some((m) => m.quoted_text && m.quoted_text.includes('Segue o contrato.')), msgs.find((m) => m.quoted_text));
    check('mensagem apagada', msgs.some((m) => m.type === 'deleted'));
    const by = (type) => msgs.filter((m) => m.type === type).map((m) => m.media && m.media.status);
    check('áudio não carregado fica registrado (não trava)', by('voice')[0] === 'not-loaded', by('voice'));
    check('documento: nome guardado e situação "não carregada"', msgs.some((m) => m.type === 'document' && m.media.name === 'contrato-honorarios.pdf' && m.media.status === 'not-loaded'));
    check('vídeo só com miniatura', by('video')[0] === 'thumbnail-only', by('video'));
    const unavailable = msgs.filter((m) => m.media && m.media.status === 'unavailable').map((m) => m.media.reason);
    check('mídia expirada e mídia apagada (URL revogada) ficam como indisponíveis', unavailable.includes('expired') && unavailable.includes('fetch-failed'), unavailable);
    const html = text(files, 'conversas/Ana Souza/conversa.html');
    check('HTML aponta as mídias por caminho local', /<img src="midias\/imagem-\d{4}\.(jpg|png)"/.test(html) && /src="midias\/figurinha-\d{4}\.webp"/.test(html));
    check('HTML escapa o texto da conversa', html.includes('Combinado &lt;b&gt;sem HTML&lt;/b&gt; &amp; &quot;aspas&quot;'));
    check('HTML com visual ANA e sem scripts', html.includes('#050B11') && !/<script/i.test(html) && html.includes("script-src 'none'"));
    const wb = XLSX.read(files['conversas/Ana Souza/conversa.xlsx'], { type: 'array' });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 });
    check('XLSX com uma linha por mensagem', rows.length === 18, rows.length);
    const unsaved = JSON.parse(text(files, 'conversas/+55 11 91234-5678/conversa.json'));
    check('formato antigo de data-id: telefone e "enviada por você"', unsaved.chat.phone === '5511912345678' && unsaved.messages.filter((m) => m.from_me).length === 3, { phone: unsaved.chat.phone });
    const fam = JSON.parse(text(files, 'conversas/Família Silva/conversa.json'));
    check('grupo reconhecido', fam.chat.kind === 'group', fam.chat.kind);
    const famImg = fam.messages.find((m) => m.type === 'image');
    check('grupo: mídia sem nome herda o autor da sequência', famImg && famImg.author === 'Ana Souza', famImg && famImg.author);
    check('grupo: avisos do sistema entram', fam.messages.filter((m) => m.kind === 'system').length === 2);
    check('grupo: autor de cada mensagem', fam.messages.some((m) => m.author === 'Bruno Lima' && m.text === 'Levo a sobremesa.'));
    const jose = JSON.parse(text(files, 'conversas/José Lima/conversa.json') || '{}');
    check('nomes que só diferem no acento: abriu o José certo', jose.messages && jose.messages[0].text === 'Sou o José com acento', jose.messages && jose.messages[0]);
    const carlos = JSON.parse(text(files, 'conversas/Carlos/conversa.json'));
    check('com nomes repetidos, abriu o Carlos certo (o segundo)', carlos.messages[0] && carlos.messages[0].text === 'Sou o Carlos 2', carlos.messages[0]);
    const report = text(files, 'relatorio.txt');
    check('relatório: situação, conversas e mídias não salvas', /Situação: concluída/.test(report) && /Mídias não salvas:/.test(report) && /contrato-honorarios\.pdf/.test(report), report.slice(0, 300));
    const after = await wa.evaluate(() => ({ unread: window.__fixture.openedUnread, open: window.__fixture.chatOpen, banner: Boolean(document.querySelector('[data-backup-chats="banner"]')) }));
    check('nenhuma conversa não lida foi aberta', after.unread.length === 0, after.unread);
    check('no fim, a conversa aberta pela extensão é fechada', after.open === false);
    check('aviso da aba some no fim', after.banner === false);
    await newExport(panel);
  }

  // ── 3. Conversa grande (5.200 mensagens) ──
  if (want('grande')) {
    await selectChats(panel, ['Arquivo Morto']);
    await setFormats(panel, 'data-format', ['json']);
    await panel.selectOption('#pace', 'rapido');
    await wa.bringToFront();
    const t0 = Date.now();
    await panel.click('#btn-export');
    const job = await waitJobEnd(panel, 600000);
    const secs = Math.round((Date.now() - t0) / 1000);
    check('conversa com 5.200 mensagens exportada', job && job.endReason === 'done', job && job.endReason);
    const { files } = await zipOf(job);
    const big = JSON.parse(text(files, 'conversas/Arquivo Morto/conversa.json'));
    const nums = big.messages.map((m) => Number((m.text.match(/(\d+)$/) || [])[1]));
    check('todas as 5.200 mensagens, sem repetir', big.messages.length === 5200 && new Set(nums).size === 5200, big.messages.length);
    check('em ordem (1 → 5.200)', nums.every((n, i) => n === i + 1));
    check('todas com data', big.messages.every((m) => m.timestamp));
    const notes = reportChat(files, 'Arquivo Morto').notes;
    check('leitura subiu até o início da conversa, em ritmo de pausas', notes.stop === 'top' && notes.olderLoads >= 12, { ...notes, segundos: secs });
    check('nenhuma mensagem ficou sem desenhar', notes.unrendered === 0, notes.unrendered);
    await newExport(panel);
  }

  // ── 4. Período ──
  if (want('periodo')) {
    await selectChats(panel, ['Arquivo Morto']);
    await setFormats(panel, 'data-format', ['json']);
    await panel.selectOption('#pace', 'rapido');
    await panel.click('[data-period="range"]');
    await panel.fill('#date-from', ymd(daysAgo(10)));
    await panel.fill('#date-to', ymd(daysAgo(3)));
    await wa.bringToFront();
    await panel.click('#btn-export');
    const job = await waitJobEnd(panel, 180000);
    const { files } = await zipOf(job);
    const part = JSON.parse(text(files, 'conversas/Arquivo Morto/conversa.json'));
    const days = new Set(part.messages.map((m) => m.timestamp.slice(0, 10)));
    check('período: só mensagens entre as datas (8 dias × 26)', part.messages.length === 208 && days.size === 8, { n: part.messages.length, days: days.size });
    const notes = reportChat(files, 'Arquivo Morto').notes;
    check('período: a leitura para no início do período, sem ler a conversa inteira', notes.stop === 'period' && notes.olderLoads <= 2, notes);
    check('período: nada lido ficou sem desenhar (as acima do período não contam)', notes.unrendered === 0, notes.unrendered);
    await newExport(panel);
    await panel.click('[data-period="all"]');
  }

  // ── 5. Cancelar no meio ──
  if (want('cancelar')) {
    // na lista, "Arquivo Morto" vem antes de "Contato 01": esta fica para depois do cancelamento
    await selectChats(panel, ['Arquivo Morto', 'Contato 01']);
    await setFormats(panel, 'data-format', ['json']);
    await panel.selectOption('#pace', 'rapido');
    await wa.bringToFront();
    await panel.click('#btn-export');
    await waitFor(async () => {
      const j = await jobOf(panel);
      return j && j.current && j.current.read > 300;
    }, 120000, 300);
    await panel.click('#btn-cancel');
    await panel.click('#cancel-ok');
    const job = await waitJobEnd(panel, 60000);
    check('cancelar: para de forma limpa', job && job.endReason === 'cancelled', job && job.endReason);
    check('cancelar: painel avisa que o que foi lido está salvo', /cancelada/.test(await panel.textContent('#job-title')), await panel.textContent('#job-title'));
    const { files } = await zipOf(job);
    const partial = JSON.parse(text(files, 'conversas/Arquivo Morto/conversa.json'));
    check('cancelar: entrega a conversa do meio, marcada como incompleta', partial.incomplete === true && partial.messages.length > 300, partial.messages.length);
    check('cancelar: conversa que ainda não tinha começado fica de fora', !Object.keys(files).some((n) => n.startsWith('conversas/Contato 01/')));
    check('cancelar: a conversa seguinte aparece como "não lida (a exportação parou antes)"', JSON.parse(text(files, 'relatorio.json')).chats.find((c) => c.title === 'Contato 01').status === 'pending');
    check('cancelar: relatório explica', /cancelada pelo usuário/.test(text(files, 'relatorio.txt')));
    await newExport(panel);
  }

  // ── 6. Fechar a aba no meio ──
  if (want('aba')) {
    await selectChats(panel, ['Arquivo Morto']);
    await setFormats(panel, 'data-format', ['json']);
    await panel.selectOption('#pace', 'rapido');
    await wa.bringToFront();
    await panel.click('#btn-export');
    await waitFor(async () => {
      const j = await jobOf(panel);
      return j && j.current && j.current.read > 200;
    }, 120000, 300);
    await wa.close();
    const job = await waitJobEnd(panel, 60000);
    check('aba fechada: o .zip sai com o que já foi lido', job && job.endReason === 'tab-closed' && job.output.state === 'saved', job && { end: job.endReason, out: job.output && job.output.state });
    const { files } = await zipOf(job);
    const partial = JSON.parse(text(files, 'conversas/Arquivo Morto/conversa.json') || '{}');
    check('aba fechada: conversa marcada como incompleta', partial.incomplete === true && partial.messages.length > 0, partial.messages && partial.messages.length);
    check('aba fechada: painel explica', /aba do WhatsApp Web foi fechada/.test(await panel.textContent('#job-title')), await panel.textContent('#job-title'));
    await panel.click('#btn-new');
    wa = await openWa();
    await panel.reload();
    await waitFor(async () => (await panel.locator('.chat-row').count()) >= 44, 30000);
  }

  // ── 7. Interface mudou no meio da exportação ──
  if (want('quebrado')) {
    await wa.close();
    wa = await openWa('?quebrar=mensagens');
    await panel.reload();
    await waitFor(async () => (await panel.locator('.chat-row').count()) >= 44, 30000);
    await selectChats(panel, ['Ana Souza']);
    await wa.bringToFront();
    await panel.click('#btn-export');
    let job = await waitJobEnd(panel, 60000);
    check('mensagens com seletor quebrado: a exportação para com "interface mudou"', job && job.endReason === 'interface-changed' && job.interfaceChanged === 'mensagens', job && { end: job.endReason, part: job.interfaceChanged });
    const warning = await panel.textContent('#job-warning');
    check('painel mostra o aviso claro', /não foi reconhecida \(mensagens\)/.test(warning) && /nenhum arquivo foi baixado/.test(warning), warning);
    check('nenhuma conversa pela metade foi exportada (sem .zip)', job && job.empty === true && !job.output, job && { empty: job.empty, output: job.output });
    await panel.click('#btn-new');
    await wa.close();
    wa = await openWa('?quebrar=datas');
    await panel.reload();
    await waitFor(async () => (await panel.locator('.chat-row').count()) >= 44, 30000);
    await selectChats(panel, ['Arquivo Morto']);
    await wa.bringToFront();
    await panel.click('#btn-export');
    job = await waitJobEnd(panel, 120000);
    check('datas sumiram da tela: para cedo com "interface mudou"', job && job.endReason === 'interface-changed' && job.interfaceChanged === 'datas-das-mensagens', job && { end: job.endReason, part: job.interfaceChanged });
    check('datas: painel mostra o aviso com a parte', /não foi reconhecida \(datas-das-mensagens\)/.test(await panel.textContent('#job-warning')), await panel.textContent('#job-warning'));
    check('o detalhe técnico fica com a conversa (vai para o diagnóstico)', job && job.chats[0].detail === 'datas-das-mensagens', job && job.chats[0]);
    check('datas: a conversa lida pela metade não vira .zip', job && job.empty === true && !job.output, job && { empty: job.empty, output: job.output });
    await panel.click('#btn-new');
    await wa.close();
    wa = await openWa();
    await panel.reload();
    await waitFor(async () => (await panel.locator('.chat-row').count()) >= 44, 30000);
  }

  // ── 8. Contatos ──
  if (want('contatos')) {
    await panel.click('#tab-contacts');
    await setFormats(panel, 'data-cformat', ['xlsx', 'csv', 'json', 'vcf']);
    await panel.selectOption('#pace', 'rapido');
    await selectChats(panel, ['Ana Souza', '+55 11 91234-5678', 'Família Silva', 'Condomínio Jardim']);
    await wa.bringToFront();
    await panel.click('#btn-export');
    const dialogOpen = await waitFor(() => panel.evaluate(() => document.getElementById('notice').open), 5000);
    check('primeira exportação de contatos: aviso de uso responsável (LGPD)', dialogOpen && /LGPD/.test(await panel.textContent('#notice-text')));
    check('aviso: só continua depois de marcar "Entendi"', await panel.isDisabled('#notice-ok'));
    await panel.check('#notice-agree');
    await panel.click('#notice-ok');
    const job = await waitJobEnd(panel, 240000);
    check('contatos exportados', job && job.endReason === 'done' && job.kind === 'contacts', job && job.endReason);
    const { files } = await zipOf(job);
    const names = Object.keys(files).sort();
    check('contatos em XLSX, CSV, JSON e VCF', ['contatos.csv', 'contatos.json', 'contatos.vcf', 'contatos.xlsx'].every((n) => names.includes(n)), names);
    const data = JSON.parse(text(files, 'contatos.json'));
    const ana = data.contacts.filter((c) => c.phone === '+5511987654321');
    check('número repetido vira um contato só, com as duas origens', ana.length === 1 && ana[0].sources.length === 2 && ana[0].name === 'Ana Souza', ana);
    check('origem individual e de grupo', ana[0] && ana[0].source_kind === 'both');
    check('contato não salvo: número pelo título', data.contacts.some((c) => c.phone === '+5511912345678'));
    const zeh = data.contacts.find((c) => c.phone === '+5521999990000');
    check('membro não salvo: número e nome do perfil', zeh && zeh.name === 'Zé', zeh);
    const condo = data.contacts.filter((c) => c.sources.some((s) => s.chat === 'Condomínio Jardim'));
    check('grupo com 230 membros lido inteiro pelo "Ver todos" (229 sem você)', condo.length === 229, condo.length);
    check('você não entra na lista', !data.contacts.some((c) => c.name === 'Você'));
    const admins = data.contacts.filter((c) => c.sources.some((s) => s.role === 'admin')).map((c) => c.name);
    check('função no grupo (admin)', ['Síndica', 'Vizinho Salvo 0030', 'Ana Souza'].every((n) => admins.includes(n)), admins);
    const vcf = text(files, 'contatos.vcf');
    check('VCF 3.0 com um cartão por número (155)', (vcf.match(/BEGIN:VCARD\r\nVERSION:3\.0\r\n/g) || []).length === 155, (vcf.match(/BEGIN:VCARD/g) || []).length);
    // (o TextDecoder tira o BOM ao decodificar: confere os bytes)
    const csvBytes = files['contatos.csv'];
    const csv = text(files, 'contatos.csv').replace(/^\uFEFF/, '');
    check('CSV com BOM e cabeçalho', csvBytes[0] === 0xef && csvBytes[1] === 0xbb && csvBytes[2] === 0xbf && csv.startsWith('"Nome","Telefone","Conversas de origem","Tipo de origem","Função no grupo"'), csv.slice(0, 60));
    const wb = XLSX.read(files['contatos.xlsx'], { type: 'array' });
    check('XLSX de contatos', XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 }).length === data.count + 1);
    const report = text(files, 'relatorio.txt');
    check('relatório conta os sem número visível', /sem número visível/.test(report), report.split('\r\n').find((l) => /sem número/.test(l)));
    const fx = await wa.evaluate(() => window.__fixture);
    check('contatos: nenhuma conversa não lida aberta e conversa fechada no fim', fx.openedUnread.length === 0 && fx.chatOpen === false);
    await newExport(panel);
    await selectChats(panel, ['Ana Souza']);
    await panel.click('#btn-export');
    await sleep(800);
    check('aviso de uso responsável aparece só uma vez', !(await panel.evaluate(() => document.getElementById('notice').open)));
    await waitJobEnd(panel, 60000);
  }

  check('sem erros de console no painel', consoleErrors.length === 0, consoleErrors.slice(0, 5));
  await ctx.close();
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n${passed}/${results.length} verificações passaram`);
  process.exit(passed === results.length ? 0 : 1);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
