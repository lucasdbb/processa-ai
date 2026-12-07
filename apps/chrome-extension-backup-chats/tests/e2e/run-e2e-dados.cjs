// Teste de ponta a ponta da LEITURA PELOS DADOS INTERNOS do WhatsApp Web (a forma
// principal desde a 1.1.0), no Chrome de verdade: carrega a extensão (dist/), serve a
// página falsa (tests/fixture/whatsapp-falso.html) no endereço do WhatsApp Web, com os
// dados internos falsos ligados, e usa o painel lateral como uma pessoa.
//   npm run build
//   CHROME_PATH=/caminho/do/chrome NODE_PATH=/pasta/com/playwright/node_modules node tests/e2e/run-e2e-dados.cjs
// ONLY=lista,conversas,periodo,grande,cancelar,aba,contatos,reserva,quebrados,vazio roda só uma parte.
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
const DOWNLOAD_OPTIONS = { downloadEvenIfExpensive: true, rmrReason: 1, isUserInitiated: true };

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
  async function openWa(query = '') {
    const p = await ctx.newPage();
    await p.goto(`https://web.whatsapp.com/${query}`);
    await p.waitForFunction(() => window.__fixture && window.__fixture.ready, null, { timeout: 15000 });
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
    const file = item && item.filename && fs.existsSync(item.filename) ? item.filename : null;
    return { item, files: fflate.unzipSync(new Uint8Array(fs.readFileSync(file))) };
  }
  const text = (files, name) => (files[name] ? fflate.strFromU8(files[name]) : '');
  const json = (files, name) => JSON.parse(text(files, name) || 'null');
  const reportChat = (files, title) => json(files, 'relatorio.json').chats.find((c) => c.title === title);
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
      if (wanted.includes(value) !== on) await b.click();
    }
  }
  /** Uma aba nova do WhatsApp (dados internos do zero) e o painel com a lista. */
  async function fresh(query = '') {
    for (const p of ctx.pages()) await p.close();
    const wa = await openWa(query);
    const panel = await openPanel();
    await panel.evaluate(() => chrome.runtime.sendMessage({ type: 'clear-job' })).catch(() => {});
    await panel.reload();
    await waitFor(async () => (await panel.locator('.chat-row').count()) >= 44, 30000);
    await panel.evaluate(() => document.querySelectorAll('#chat-list input:checked').forEach((i) => i.click()));
    return { wa, panel };
  }
  const fixture = (wa) => wa.evaluate(() => ({
    opened: window.__fixture.opened,
    openedUnread: window.__fixture.openedUnread,
    forbidden: window.__fixture.forbidden,
    downloads: window.__fixture.downloads,
    storeLoads: window.__fixture.storeLoads,
    maxLoadsRunning: window.__fixture.maxLoadsRunning,
    dbPages: window.__fixture.dbPages,
    maxDbRunning: window.__fixture.maxDbRunning,
    byId: window.__fixture.byId,
    groupFetches: window.__fixture.groupFetches,
    chatOpen: window.__fixture.chatOpen,
    mediaSizes: window.__fixture.mediaSizes,
    unread: Object.fromEntries(window.require('WAWebCollections').Chat.getModelsArray().filter((c) => c.unreadCount).map((c) => [c.formattedTitle, c.unreadCount])),
  }));

  /**
   * Aba escondida, só para o content script da extensão (o mundo isolado dela): o Chrome
   * sem interface não esconde abas, e é esse valor que o leitor consulta.
   */
  async function hideForExtension(wa, hidden) {
    const cdp = await ctx.newCDPSession(wa);
    const contexts = [];
    cdp.on('Runtime.executionContextCreated', (e) => contexts.push(e.context));
    await cdp.send('Runtime.enable');
    await sleep(300);
    const iso = contexts.find((c) => c.auxData && c.auxData.type === 'isolated' && String(c.origin || '').includes(extId));
    if (!iso) {
      await cdp.detach();
      return null;
    }
    const expression = hidden
      ? "Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.visibilityState"
      : 'delete document.visibilityState; document.visibilityState';
    const r = await cdp.send('Runtime.evaluate', { expression, contextId: iso.id, returnByValue: true });
    await cdp.detach();
    return r.result && r.result.value;
  }
  async function exportOne(panel, wa, title, timeout = 180000) {
    await selectChats(panel, [title]);
    await setFormats(panel, 'data-format', ['json']);
    await panel.selectOption('#pace', 'rapido');
    await wa.bringToFront();
    await panel.click('#btn-export');
    return waitJobEnd(panel, timeout);
  }

  // ── 1. Lista pelos dados internos ──
  if (want('lista')) {
    const t0 = Date.now();
    const { wa, panel } = await fresh();
    const rows = await panel.locator('.chat-row').count();
    check('lista pelos dados internos: 44 conversas + 1 arquivada', rows === 45, rows);
    check('painel diz que lê pelos dados do WhatsApp Web, sem abrir as conversas', /dados do WhatsApp Web: as conversas não são abertas/.test(await panel.textContent('#list-source')), await panel.textContent('#list-source'));
    const names = await panel.locator('.chat-name').allTextContents();
    check('conversa fixada primeiro, arquivada no fim', names[0] === 'Família Silva' && names[names.length - 1] === 'Arquivada Antiga', [names[0], names[names.length - 1]]);
    const archived = panel.locator('.chat-row').filter({ has: panel.locator('.chat-name[title="Arquivada Antiga"]') });
    check('selo "arquivada"', /arquivada/.test(await archived.textContent()));
    const unread = panel.locator('.chat-row').filter({ has: panel.locator('.chat-name[title="Grupo Não Lido"]') });
    check('não lida: selo e caixa liberada (é lida sem abrir)', !(await unread.locator('input').isDisabled()) && /não lida/.test(await unread.textContent()));
    check('nota explica que a não lida continua não lida', /lida sem ser aberta e continua não lida/.test(await panel.textContent('#unread-note')), await panel.textContent('#unread-note'));
    await panel.check('#select-all');
    const all = await panel.textContent('#selected-count');
    check('selecionar todas inclui a não lida e a arquivada', all === '45 de 45', all);
    await panel.uncheck('#select-all');
    const fx = await fixture(wa);
    check('listar não abriu nenhuma conversa', fx.opened.length === 0, fx.opened);
    console.log(`      (lista em ${((Date.now() - t0) / 1000).toFixed(1)} s, com a abertura das abas)`);
  }

  // ── 2. Conversas: sem abrir, com mídias, não lida, LID ──
  if (want('conversas')) {
    const { wa, panel } = await fresh();
    await selectChats(panel, ['Ana Souza', '+55 11 91234-5678', 'Família Silva', 'Grupo Não Lido', ['Carlos', 1], 'José Lima']);
    await setFormats(panel, 'data-format', ['html', 'xlsx', 'json', 'md']);
    await panel.click('[data-media="with"]');
    check('escolha "Com mídias" marcada, com a dica do tempo', (await panel.getAttribute('[data-media="with"]', 'aria-checked')) === 'true' && /Demora mais/.test(await panel.textContent('#media-hint')), await panel.textContent('#media-hint'));
    await panel.selectOption('#pace', 'rapido');
    check('botão diz quantas conversas', (await panel.textContent('#btn-export-label')) === 'Exportar 6 conversas', await panel.textContent('#btn-export-label'));
    await wa.bringToFront();
    await panel.click('#btn-export');
    const job = await waitJobEnd(panel, 240000);
    check('exportação termina e o .zip é salvo', job && job.endReason === 'done' && job.output && job.output.state === 'saved', job && { end: job.endReason, out: job.output });
    check('todas lidas pelos dados internos', job && job.chats.every((c) => c.source === 'store' && c.status === 'done'), job && job.chats.map((c) => [c.title, c.status, c.source, c.reason, c.detail]));
    const fx = await fixture(wa);
    check('nenhuma conversa foi aberta na tela', fx.opened.length === 0 && fx.chatOpen === false, fx.opened);
    check('a não lida continua não lida (3)', fx.unread['Grupo Não Lido'] === 3 && fx.openedUnread.length === 0, fx.unread);
    check('nenhuma função que marca, envia ou apaga foi chamada', fx.forbidden.length === 0, fx.forbidden);
    check('mídias baixadas com as opções do próprio WhatsApp Web', fx.downloads.length > 0 && fx.downloads.every((d) => JSON.stringify(d.opts) === JSON.stringify(DOWNLOAD_OPTIONS)), fx.downloads.map((d) => d.type));
    check('visualização única nunca é baixada', !fx.downloads.some((d) => d.viewOnce));
    check('histórico pelo banco local, sem o carregador e sem duas consultas juntas', fx.dbPages >= 6 && fx.storeLoads === 0 && fx.maxDbRunning === 1, { consultas: fx.dbPages, cargas: fx.storeLoads, max: fx.maxDbRunning });
    check('mídias de mensagens fora da memória buscadas pelo identificador', fx.byId > 0, fx.byId);

    const { files } = await zipOf(job);
    const names = Object.keys(files);
    check('uma pasta por conversa (6) + relatório + LEIA-ME', ['Ana Souza', '+55 11 91234-5678', 'Família Silva', 'Grupo Não Lido', 'Carlos', 'José Lima'].every((t) => names.includes(`conversas/${t}/conversa.json`)) && names.includes('relatorio.txt') && names.includes('LEIA-ME.txt'), names.filter((n) => !n.includes('/midias/')));
    const ana = json(files, 'conversas/Ana Souza/conversa.json');
    const msgs = ana.messages;
    check('todas as mensagens da Ana (17 + 1 aviso)', msgs.length === 18 && msgs.filter((m) => m.kind === 'system').length === 1, msgs.length);
    check('telefone da conversa', ana.chat.phone === '5511987654321' && ana.chat.kind === 'individual', ana.chat);
    const first = msgs.find((m) => m.text === 'Bom dia! Tudo certo para a reunião?');
    check('data e hora exatas (com segundos)', first && first.timestamp.startsWith(`${ymd(daysAgo(9))}T09:00:00`), first && first.timestamp);
    check('ordem cronológica', msgs.every((m, i) => i === 0 || m.timestamp >= msgs[i - 1].timestamp));
    check('enviadas por você', msgs.filter((m) => m.from_me).length === 4, msgs.filter((m) => m.from_me).length);
    check('emoji, texto longo completo e texto com HTML', msgs.some((m) => m.text === 'Tudo certo 😀 até amanhã.') && msgs.some((m) => m.text.endsWith('FIM DO TEXTO') && m.text.length > 400) && msgs.some((m) => m.text === 'Combinado <b>sem HTML</b> & "aspas"'));
    check('resposta: autor e texto citado', msgs.some((m) => m.quoted_text === 'Ana Souza\nSegue o contrato.'), msgs.find((m) => m.quoted_text));
    check('mensagem apagada', msgs.some((m) => m.type === 'deleted'));
    const media = msgs.filter((m) => m.media);
    const saved = media.filter((m) => m.media.status === 'saved');
    const sizes = saved.map((m) => files[`conversas/Ana Souza/${m.media.file}`] ? files[`conversas/Ana Souza/${m.media.file}`].length : -1).sort((a, b) => a - b);
    const expected = [fx.mediaSizes.img1, fx.mediaSizes.img2, fx.mediaSizes.sticker1, fx.mediaSizes.voice, fx.mediaSizes.pdf].sort((a, b) => a - b);
    check('5 mídias salvas byte a byte (2 imagens, figurinha, áudio, PDF)', JSON.stringify(sizes) === JSON.stringify(expected), { sizes, expected });
    check('nome das mídias começa pela data da mensagem', saved.every((m) => /^midias\/\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}-(imagem|figurinha|voz|documento)-\d{4}\.(jpg|png|webp|ogg|pdf)$/.test(m.media.file)), saved.map((m) => m.media.file));
    const why = (status, reason) => media.filter((m) => m.media.status === status && m.media.reason === reason).length;
    check('vídeo grande demais fica de fora, com o motivo', why('not-loaded', 'too-large') === 1);
    check('mídias expiradas (2) registradas, sem travar', why('unavailable', 'expired') === 2);
    check('visualização única registrada', why('unavailable', 'view-once') === 1);
    check('documento com o nome original', media.some((m) => m.type === 'document' && m.media.name === 'contrato-honorarios.pdf' && m.media.status === 'saved'));
    const html = text(files, 'conversas/Ana Souza/conversa.html');
    check('HTML aponta as mídias por caminho local e explica as que faltam', /<img src="midias\/\d{4}-\d{2}-\d{2}_[\d-]+-imagem-\d{4}\.(jpg|png)"/.test(html) && html.includes('visualização única: o WhatsApp não deixa salvar') && html.includes('<audio controls'));
    check('HTML sem scripts', !/<script/i.test(html) && html.includes("script-src 'none'"));
    const wb = XLSX.read(files['conversas/Ana Souza/conversa.xlsx'], { type: 'buffer' });
    check('XLSX com uma linha por mensagem', XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 }).length === 19);
    const unsaved = json(files, 'conversas/+55 11 91234-5678/conversa.json');
    check('contato não salvo: telefone e 6 mensagens', unsaved.chat.phone === '5511912345678' && unsaved.messages.length === 6 && unsaved.messages.filter((m) => m.from_me).length === 3, { phone: unsaved.chat.phone, n: unsaved.messages.length });
    const fam = json(files, 'conversas/Família Silva/conversa.json');
    const sys = fam.messages.filter((m) => m.kind === 'system').map((m) => m.text);
    check('grupo: avisos do sistema em texto', sys.includes('Ana Souza criou o grupo "Família Silva"') && sys.includes('Bruno Lima entrou usando o link de convite deste grupo'), sys);
    check('grupo: pessoa citada sem nome nem número continua no aviso ("adicionou alguém")', sys.includes('Ana Souza adicionou alguém') && sys.includes('Bruno Lima entrou no grupo'), sys);
    const anon = fam.messages.find((m) => m.text === 'Mensagem de quem não está nos contatos');
    check('grupo: autor desconhecido não herda o nome da mensagem anterior', anon && anon.author === 'Contato sem nome' && !anon.author_phone, anon);
    const ze = fam.messages.find((m) => m.text === 'Oi gente');
    check('grupo: autor não salvo pelo nome de perfil e número', ze && ze.author === 'Zé' && ze.author_phone === '5521999990000', ze);
    const famImg = fam.messages.find((m) => m.type === 'image');
    check('grupo: foto salva com o autor certo', famImg && famImg.author === 'Ana Souza' && famImg.media.status === 'saved', famImg);
    const naoLida = json(files, 'conversas/Grupo Não Lido/conversa.json');
    const lastNaoLida = naoLida.messages[naoLida.messages.length - 1];
    check('não lida exportada sem abrir (15 mensagens)', naoLida.messages.length === 15 && lastNaoLida.text === 'novidade' && lastNaoLida.author === 'Alguém', naoLida.messages.length);
    const carlos = json(files, 'conversas/Carlos/conversa.json');
    check('contato com identificador privado (LID): número pela correspondência local', carlos.chat.phone === '5531900002222' && carlos.messages[0].text === 'Sou o Carlos 2', { phone: carlos.chat.phone, text: carlos.messages[0] && carlos.messages[0].text });
    const jose = json(files, 'conversas/José Lima/conversa.json');
    check('nomes que só diferem no acento: o José certo', jose.messages[0].text === 'Sou o José com acento');
    const report = text(files, 'relatorio.txt');
    check('relatório diz como foi lido', /Leitura: pelos dados do WhatsApp Web, sem abrir as conversas/.test(report) && /visualização única/.test(report), report.split('\r\n').find((l) => l.startsWith('Leitura')));
    const md = text(files, 'conversas/Ana Souza/conversa.md');
    check('Markdown: título, um título por dia e cada mensagem com hora e autor', md.startsWith('# Ana Souza\n') && /\n## \d{2}\/\d{2}\/\d{4}\n/.test(md) && md.includes('· Ana Souza**  \nBom dia! Tudo certo para a reunião?') && md.includes('· Você**  \nTudo certo 😀 até amanhã.'), md.slice(0, 300));
    check('Markdown: imagem embutida, documento como link, mídia que faltou com o motivo', /!\[Imagem\]\(midias\/\d{4}-\d{2}-\d{2}_[\d-]+-imagem-\d{4}\.(jpg|png)\)/.test(md) && /\[contrato-honorarios\.pdf\]\(midias\/[^)]+\.pdf\)/.test(md) && md.includes('visualização única: o WhatsApp não deixa salvar'));
    check('Markdown: texto com HTML sai literal (sem virar HTML)', md.includes('Combinado \\<b>sem HTML\\</b> & "aspas"'));
    check('LEIA-ME explica o conversa.md', /conversa\.md: texto em Markdown/.test(text(files, 'LEIA-ME.txt')));
    check('painel: "Exportação concluída"', (await panel.textContent('#job-title')) === 'Exportação concluída');
  }

  // ── 3. Período ──
  if (want('periodo')) {
    const { wa, panel } = await fresh();
    await selectChats(panel, ['Arquivo Morto']);
    await setFormats(panel, 'data-format', ['json']);
    await panel.selectOption('#pace', 'rapido');
    await panel.click('[data-period="range"]');
    await panel.fill('#date-from', ymd(daysAgo(7)));
    await panel.fill('#date-to', ymd(daysAgo(0)));
    await wa.bringToFront();
    await panel.click('#btn-export');
    const job = await waitJobEnd(panel, 120000);
    const { files } = await zipOf(job);
    const part = json(files, 'conversas/Arquivo Morto/conversa.json');
    const days = new Set(part.messages.map((m) => m.timestamp.slice(0, 10)));
    check('período: só as mensagens entre as datas (8 dias × 26)', part.messages.length === 208 && days.size === 8, { n: part.messages.length, days: days.size });
    const notes = reportChat(files, 'Arquivo Morto').notes;
    check('período: para no início do período, sem carregar a conversa inteira', notes.stop === 'period' && notes.olderLoads <= 3, notes);
    const fx = await fixture(wa);
    check('período: poucas cargas pedidas ao WhatsApp', fx.storeLoads <= 3, fx.storeLoads);
    // volta ao formulário e ao período "Tudo" (a preferência fica guardada para as próximas partes)
    await panel.click('#btn-new');
    await panel.waitForSelector('#form-view:not([hidden])', { timeout: 20000 });
    await panel.click('[data-period="all"]');
  }

  // ── 4. Conversa grande ──
  if (want('grande')) {
    {
      // pelo banco local (o caminho principal da 1.2.0)
      const { wa, panel } = await fresh();
      const t0 = Date.now();
      const job = await exportOne(panel, wa, 'Arquivo Morto', 300000);
      const secs = Math.round((Date.now() - t0) / 1000);
      const { files } = await zipOf(job);
      const big = json(files, 'conversas/Arquivo Morto/conversa.json');
      const nums = big.messages.map((m) => Number((m.text.match(/(\d+)$/) || [])[1]));
      const fx = await fixture(wa);
      const notes = reportChat(files, 'Arquivo Morto').notes;
      check('banco local: 5.200 mensagens, em ordem, sem repetir', big.messages.length === 5200 && nums.every((n, i) => n === i + 1), big.messages.length);
      check('banco local: "início da conversa" confirmado pela consulta vazia, sem o carregador', notes.stop === 'top' && fx.storeLoads === 0 && fx.dbPages === 12 && fx.maxDbRunning === 1, { ...notes, consultas: fx.dbPages, cargas: fx.storeLoads, segundos: secs });
    }
    // pelo carregador (reserva quando o banco local não existe)
    const { wa, panel } = await fresh('?banco=sem');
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
    const big = json(files, 'conversas/Arquivo Morto/conversa.json');
    const nums = big.messages.map((m) => Number((m.text.match(/(\d+)$/) || [])[1]));
    check('todas as 5.200 mensagens, sem repetir', big.messages.length === 5200 && new Set(nums).size === 5200, big.messages.length);
    check('em ordem (1 → 5.200)', nums.every((n, i) => n === i + 1));
    check('todas com data exata', big.messages.every((m) => m.timestamp));
    const notes = reportChat(files, 'Arquivo Morto').notes;
    const fx = await fixture(wa);
    check('subiu até o início, uma carga por pausa', notes.stop === 'top' && notes.olderLoads === 52 && fx.storeLoads === 52, { ...notes, cargas: fx.storeLoads, segundos: secs });
    check('nenhuma conversa aberta na tela', fx.opened.length === 0);
  }

  // ── 5. Cancelar no meio ──
  if (want('cancelar')) {
    const { wa, panel } = await fresh('?banco=sem');
    await selectChats(panel, ['Arquivo Morto', 'Contato 01']);
    await setFormats(panel, 'data-format', ['json']);
    await panel.selectOption('#pace', 'rapido');
    await wa.bringToFront();
    await panel.click('#btn-export');
    await waitFor(async () => {
      const j = await jobOf(panel);
      return j && j.current && j.current.read > 1000;
    }, 120000, 300);
    await panel.click('#btn-cancel');
    await panel.click('#cancel-ok');
    const job = await waitJobEnd(panel, 60000);
    check('cancelar: para de forma limpa', job && job.endReason === 'cancelled', job && job.endReason);
    const { files } = await zipOf(job);
    const partial = json(files, 'conversas/Arquivo Morto/conversa.json') || {};
    check('cancelar: entrega o que já foi lido, marcado como incompleto', partial.incomplete === true && partial.messages.length > 1000 && partial.messages.length < 5200, partial.messages && partial.messages.length);
    const nums = (partial.messages || []).map((m) => Number((m.text.match(/(\d+)$/) || [])[1]));
    check('cancelar: o parcial é o fim da conversa, em ordem e sem buracos', nums.length > 0 && nums[nums.length - 1] === 5200 && nums.every((n, i) => i === 0 || n === nums[i - 1] + 1));
    check('cancelar: a conversa seguinte não começou', !Object.keys(files).some((n) => n.startsWith('conversas/Contato 01/')) && reportChat(files, 'Contato 01').status === 'pending');
  }

  // ── 6. Fechar a aba no meio ──
  if (want('aba')) {
    const { wa, panel } = await fresh('?banco=sem');
    await selectChats(panel, ['Arquivo Morto']);
    await setFormats(panel, 'data-format', ['json']);
    await panel.selectOption('#pace', 'rapido');
    await wa.bringToFront();
    await panel.click('#btn-export');
    await waitFor(async () => {
      const j = await jobOf(panel);
      return j && j.current && j.current.read > 600;
    }, 120000, 300);
    await wa.close();
    const job = await waitJobEnd(panel, 60000);
    check('aba fechada: o .zip sai com o que já foi lido', job && job.endReason === 'tab-closed' && job.output && job.output.state === 'saved', job && { end: job.endReason, out: job.output && job.output.state });
    const { files } = await zipOf(job);
    const partial = json(files, 'conversas/Arquivo Morto/conversa.json') || {};
    check('aba fechada: conversa marcada como incompleta', partial.incomplete === true && partial.messages.length > 500, partial.messages && partial.messages.length);
  }

  // ── 7. Contatos pelos dados internos ──
  if (want('contatos')) {
    const { wa, panel } = await fresh();
    await panel.click('#tab-contacts');
    await selectChats(panel, ['Ana Souza', '+55 11 91234-5678', 'Família Silva', 'Condomínio Jardim', ['Carlos', 1], 'Grupo Não Lido']);
    await setFormats(panel, 'data-cformat', ['xlsx', 'csv', 'json', 'vcf']);
    await panel.selectOption('#pace', 'rapido');
    await panel.click('#btn-export');
    const dialogOpen = await waitFor(async () => panel.evaluate(() => document.getElementById('notice').open), 3000);
    if (dialogOpen) {
      check('aviso de uso responsável (LGPD) antes da primeira exportação de contatos', /LGPD/.test(await panel.textContent('#notice-text')));
      await panel.check('#notice-agree');
      await panel.click('#notice-ok');
    }
    const job = await waitJobEnd(panel, 120000);
    check('contatos exportados pelos dados internos', job && job.endReason === 'done' && job.chats.every((c) => c.source === 'store' && c.status === 'done'), job && job.chats.map((c) => [c.title, c.status, c.source, c.detail]));
    const { files } = await zipOf(job);
    const data = json(files, 'contatos.json');
    const byPhone = (p) => data.contacts.find((c) => c.phone === p);
    const ana = byPhone('+5511987654321');
    check('número repetido vira um contato só, com as três origens', ana && ana.sources.length === 3 && ana.source_kind === 'both', ana);
    check('função no grupo (admin)', ana && ana.sources.some((s) => s.chat === 'Família Silva' && s.role === 'admin'));
    check('contato não salvo e contato com LID, com número', Boolean(byPhone('+5511912345678')) && Boolean(byPhone('+5531900002222')));
    const ze = byPhone('+5521999990000');
    check('membro não salvo: nome de perfil', ze && ze.name === 'Zé', ze);
    const condo = data.contacts.filter((c) => c.sources.some((s) => s.chat === 'Condomínio Jardim'));
    check('grupo de 230 membros inteiro (229 sem você), sem abrir "Ver todos"', condo.length === 229, condo.length);
    check('membros salvos também saem com número (a tela não mostra)', condo.filter((c) => c.phone).length === 228, condo.filter((c) => c.phone).length);
    check('você não entra na lista', !byPhone('+5511900000000'));
    const vcf = text(files, 'contatos.vcf');
    const withPhone = data.contacts.filter((c) => c.phone).length;
    check('VCF com um cartão por número', (vcf.match(/BEGIN:VCARD\r\nVERSION:3\.0\r\n/g) || []).length === withPhone, { cards: (vcf.match(/BEGIN:VCARD/g) || []).length, withPhone });
    const fx = await fixture(wa);
    check('contatos: nenhuma conversa aberta e nada marcado', fx.opened.length === 0 && fx.forbidden.length === 0 && fx.unread['Grupo Não Lido'] === 3, { opened: fx.opened, forbidden: fx.forbidden });
    await panel.click('#btn-new');
    await panel.click('#tab-chats');
  }

  // ── 8. Reserva: sem o carregador de mensagens antigas, a conversa vai pela tela ──
  if (want('reserva')) {
    const { wa, panel } = await fresh('?dados=sem-carregador&banco=sem');
    await selectChats(panel, ['Ana Souza', 'Grupo Não Lido', 'Arquivada Antiga']);
    await setFormats(panel, 'data-format', ['json']);
    await panel.selectOption('#pace', 'rapido');
    await wa.bringToFront();
    await panel.click('#btn-export');
    const job = await waitJobEnd(panel, 180000);
    const ana = job && job.chats.find((c) => c.title === 'Ana Souza');
    const unread = job && job.chats.find((c) => c.title === 'Grupo Não Lido');
    check('sem o carregador: a conversa vai pela tela', ana && ana.status === 'done' && ana.source === 'dom' && /sem-carregador/.test(ana.detail || ''), ana);
    check('pela tela, a não lida fica de fora (abrir marcaria como lida)', unread && unread.status === 'skipped' && unread.reason === 'unread', unread);
    const arq = job && job.chats.find((c) => c.title === 'Arquivada Antiga');
    check('arquivada (não está na lista da tela): erro com o motivo, sem procurar na tela', arq && arq.status === 'error' && arq.reason === 'store-failed' && /sem-carregador/.test(arq.detail || ''), arq);
    const { files } = await zipOf(job);
    const json1 = json(files, 'conversas/Ana Souza/conversa.json');
    check('conversa completa pela tela (16 + 1 aviso)', json1 && json1.messages.length === 17, json1 && json1.messages.length);
    const report = text(files, 'relatorio.txt');
    check('relatório traz o detalhe técnico', /Detalhe técnico: dados-internos:sem-carregador/.test(report));
    const fx = await fixture(wa);
    check('só a conversa lida pela tela foi aberta, e fechada no fim', JSON.stringify(fx.opened) === JSON.stringify(['Ana Souza']) && fx.chatOpen === false && fx.openedUnread.length === 0, fx.opened);
  }

  // ── 9. Dados internos quebrados: tudo pela tela ──
  if (want('quebrados')) {
    const { panel } = await fresh('?dados=quebrados');
    const rows = await panel.locator('.chat-row').count();
    check('dados quebrados: lista pela tela (44, sem a arquivada)', rows === 44, rows);
    check('painel avisa que lê pela tela (modo de reserva)', /pela tela \(modo de reserva\)/.test(await panel.textContent('#list-source')), await panel.textContent('#list-source'));
    const unread = panel.locator('.chat-row').filter({ has: panel.locator('.chat-name[title="Grupo Não Lido"]') });
    check('pela tela, a não lida volta a ficar bloqueada', await unread.locator('input').isDisabled());
  }

  // ── 10. Nada exportado: sem .zip vazio, com diagnóstico ──
  if (want('vazio')) {
    const { wa, panel } = await fresh('?dados=sem-carregador&banco=sem');
    const before = await sw.evaluate(() => chrome.downloads.search({}).then((r) => r.length));
    await selectChats(panel, ['Grupo Não Lido']);
    await wa.bringToFront();
    await panel.click('#btn-export');
    const job = await waitJobEnd(panel, 60000);
    check('nada exportado: termina sem .zip', job && job.empty === true && !job.output, job && { empty: job.empty, output: job.output });
    const after = await sw.evaluate(() => chrome.downloads.search({}).then((r) => r.length));
    check('nenhum download foi feito', after === before, { before, after });
    check('painel explica: "Nenhuma conversa foi exportada"', (await panel.textContent('#job-title')) === 'Nenhuma conversa foi exportada' && /Nenhum arquivo foi baixado/.test(await panel.textContent('#job-current')), await panel.textContent('#job-title'));
    check('motivo da conversa na lista', /pulada: tem mensagens não lidas/.test(await panel.textContent('#job-chats')), await panel.textContent('#job-chats'));
    check('botão "Copiar diagnóstico" aparece', await panel.isVisible('#btn-diag'));
    await panel.click('#btn-diag');
    const diag = await waitFor(async () => {
      const v = await panel.inputValue('#diag-output');
      return v.startsWith('{') ? v : null;
    }, 10000);
    let parsed = null;
    try {
      parsed = JSON.parse(diag);
    } catch {
      parsed = null;
    }
    check('diagnóstico: versões, fonte e partes encontradas', parsed && parsed.extension === ver && parsed.list.source === 'store' && parsed.page && parsed.page.bridgeAttribute === ver && parsed.page.store && parsed.page.store.modules && parsed.page.store.modules.loader === false, parsed && { list: parsed.list, bridge: parsed.page && parsed.page.bridgeAttribute });
    const leaks = ['Grupo Não Lido', 'Ana Souza', 'Alguém', 'novidade', '5511', '+55'].filter((s) => (diag || '').includes(s));
    check('diagnóstico sem nomes, números ou mensagens', diag && leaks.length === 0, leaks);
    await panel.click('#diag-copy');
    const status = await waitFor(async () => (await panel.textContent('#diag-status')) || null, 3000);
    check('copiar: confirma ou explica como copiar à mão', /copiado|selecione o texto/.test(status || ''), status);
    await panel.click('#diag-close');
    // painel fechado e aberto de novo (sem a lista carregada): o diagnóstico ainda acha
    // a aba do WhatsApp (a do trabalho) e diz de onde veio a última lista
    await panel.close();
    const panel2 = await openPanel();
    await panel2.waitForSelector('#job-view:not([hidden])', { timeout: 15000 });
    await panel2.click('#btn-diag');
    const diag2 = await waitFor(async () => {
      const v = await panel2.inputValue('#diag-output');
      return v.startsWith('{') ? v : null;
    }, 10000);
    let parsed2 = null;
    try {
      parsed2 = JSON.parse(diag2);
    } catch {
      parsed2 = null;
    }
    check('painel reaberto: diagnóstico ainda lê a aba e a fonte da lista', parsed2 && parsed2.page && parsed2.page.bridgeAttribute === ver && parsed2.list && parsed2.list.source === 'store' && parsed2.list.saved === true && parsed2.list.chats === 45, parsed2 && { list: parsed2.list, page: parsed2.page && (parsed2.page.error || parsed2.page.bridgeAttribute) });
    await panel2.click('#diag-close');
    await panel2.click('#btn-new');
  }

  // ── 11. Carregador de mensagens antigas lento, com erro ou sem fim ──
  if (want('carregador')) {
    {
      // arquivada, com histórico maior que a memória: pelos dados internos, sem a tela
      const { wa, panel } = await fresh();
      const job = await exportOne(panel, wa, 'Arquivada Antiga');
      const { files } = await zipOf(job);
      const arq = json(files, 'conversas/Arquivada Antiga/conversa.json');
      const fx = await fixture(wa);
      check('arquivada: exportada inteira pelos dados internos (12)', job && job.chats[0].status === 'done' && arq && arq.messages.length === 12 && fx.opened.length === 0, job && [job.chats[0].status, arq && arq.messages.length]);
    }
    {
      // a 2.ª carga passa do prazo da ponte (20 s) e só termina depois
      const { wa, panel } = await fresh('?carregador=lento&carga=5&banco=sem');
      const job = await exportOne(panel, wa, 'Ana Souza', 240000);
      const c = job && job.chats[0];
      const fx = await fixture(wa);
      const { files } = await zipOf(job);
      const ana = json(files, 'conversas/Ana Souza/conversa.json');
      check('carregador lento: espera a carga atrasada e termina completa', c && c.status === 'done' && ana && ana.messages.length === 18 && !ana.incomplete, c && [c.status, c.reason, c.detail, ana && ana.messages.length]);
      check('carregador lento: nunca duas cargas ao mesmo tempo', fx.maxLoadsRunning === 1, { max: fx.maxLoadsRunning, cargas: fx.storeLoads });
    }
    {
      // depois da 1.ª carga, o carregador dá erro (ex.: sem internet)
      const { wa, panel } = await fresh('?carregador=falha&carga=5&banco=sem');
      const job = await exportOne(panel, wa, 'Ana Souza');
      const c = job && job.chats[0];
      check('carregador com erro: a conversa sai incompleta (não "completa")', c && c.status === 'partial' && c.reason === 'stuck' && /carregador-com-erro/.test(c.detail || ''), c && [c.status, c.reason, c.detail]);
      const { files } = await zipOf(job);
      const ana = json(files, 'conversas/Ana Souza/conversa.json');
      check('carregador com erro: as 15 mais recentes salvas, marcadas como incompletas', ana && ana.incomplete === true && ana.messages.length === 15 && ana.messages[ana.messages.length - 1].text === 'Até logo!', ana && { n: ana.messages.length, incomplete: ana.incomplete });
      check('carregador com erro: painel e relatório dizem por quê', /não terminou de carregar mensagens antigas/.test(await panel.textContent('#job-chats')) && /o WhatsApp Web não terminou de carregar mensagens antigas/.test(text(files, 'relatorio.txt')), await panel.textContent('#job-chats'));
    }
    {
      // depois da 1.ª carga, lista vazia sem o WhatsApp dizer que acabou
      const { wa, panel } = await fresh('?carregador=sem-fim&carga=5&banco=sem');
      const job = await exportOne(panel, wa, 'Ana Souza');
      const c = job && job.chats[0];
      const fx = await fixture(wa);
      check('carregador sem fim: "não confirmou o início", incompleta', c && c.status === 'partial' && c.reason === 'unconfirmed', c && [c.status, c.reason, c.detail]);
      check('carregador sem fim: três tentativas com pausa e para', fx.storeLoads === 4 && fx.maxLoadsRunning === 1, { cargas: fx.storeLoads, max: fx.maxLoadsRunning });
      const { files } = await zipOf(job);
      const report = text(files, 'relatorio.txt');
      check('carregador sem fim: o relatório explica e diz o que fazer', /não confirmou que não há mensagens mais antigas/.test(report) && /role até o início e exporte de novo/.test(report), report.split('\r\n').filter((l) => /confirm/.test(l)));
      check('carregador sem fim: painel diz "incompleta"', /incompleta: o WhatsApp Web não confirmou o início da conversa/.test(await panel.textContent('#job-chats')), await panel.textContent('#job-chats'));
    }
  }

  // ── 12. Cargas grandes e mensagem nova no meio da leitura ──
  if (want('carga')) {
    const { wa, panel } = await fresh('?carga=1500&banco=sem');
    await selectChats(panel, ['Arquivo Morto']);
    await setFormats(panel, 'data-format', ['json']);
    await panel.selectOption('#pace', 'rapido');
    await wa.bringToFront();
    await panel.click('#btn-export');
    // a leitura da memória já passou: a mensagem nova fica depois da referência
    await waitFor(async () => (await fixture(wa)).storeLoads >= 2, 60000, 100);
    await wa.evaluate(() => window.__fixture.addIncoming('Arquivo Morto', 'Mensagem número 5201'));
    const job = await waitJobEnd(panel, 240000);
    const { files } = await zipOf(job);
    const big = json(files, 'conversas/Arquivo Morto/conversa.json');
    const nums = big.messages.map((m) => Number((m.text.match(/(\d+)$/) || [])[1]));
    check('cargas de 1.500 de uma vez: todas as mensagens, sem repetir nem pular', big.messages.length === 5201 && new Set(nums).size === 5201 && nums.slice(0, 5200).every((n, i) => n === i + 1), { n: big.messages.length });
    check('mensagem que chegou durante a leitura também entra, no fim', nums[nums.length - 1] === 5201, nums.slice(-2));
    const fx = await fixture(wa);
    check('quatro cargas (10 na memória + 3 × 1.500 + 690)', fx.storeLoads === 4 && reportChat(files, 'Arquivo Morto').notes.stop === 'top', { cargas: fx.storeLoads, notes: reportChat(files, 'Arquivo Morto').notes });
  }

  // ── 13. Aba escondida: pausa e avisa o painel também pelos dados internos ──
  if (want('pausa')) {
    const { wa, panel } = await fresh('?banco=sem');
    await selectChats(panel, ['Arquivo Morto']);
    await setFormats(panel, 'data-format', ['json']);
    await panel.selectOption('#pace', 'rapido');
    await wa.bringToFront();
    await panel.click('#btn-export');
    await waitFor(async () => {
      const j = await jobOf(panel);
      return j && j.current && j.current.read > 300;
    }, 120000, 200);
    const state = await hideForExtension(wa, true);
    check('aba escondida simulada para a extensão', state === 'hidden', state);
    const paused = await waitFor(async () => {
      const j = await jobOf(panel);
      return j && j.state === 'paused' ? j : null;
    }, 20000, 300);
    check('pelos dados internos, a aba escondida pausa e o painel mostra', paused && (await panel.isVisible('#job-paused')), paused && paused.state);
    check('a pausa não zera a contagem lida', paused && paused.current && paused.current.read > 300, paused && paused.current);
    const loadsWhilePaused = (await fixture(wa)).storeLoads;
    await sleep(4000);
    check('nada é pedido ao WhatsApp enquanto a aba está escondida', (await fixture(wa)).storeLoads === loadsWhilePaused, { antes: loadsWhilePaused, depois: (await fixture(wa)).storeLoads });
    await hideForExtension(wa, false);
    const job = await waitJobEnd(panel, 600000);
    const { files } = await zipOf(job);
    const big = json(files, 'conversas/Arquivo Morto/conversa.json');
    check('depois de voltar, termina completa', job && job.chats[0].status === 'done' && big.messages.length === 5200, job && [job.chats[0].status, big && big.messages.length]);
  }

  // ── 14. Banco local: ordem invertida, forma antiga e erro no meio ──
  if (want('banco')) {
    for (const [mode, label] of [['desc', 'páginas da mais nova para a mais antiga'], ['antigo', 'só a forma antiga (msgFindQuery)'], ['quebra', 'erro na 2.ª consulta: segue pelo carregador']]) {
      const { wa, panel } = await fresh(`?banco=${mode}`);
      const job = await exportOne(panel, wa, 'Arquivo Morto', 600000);
      const { files } = await zipOf(job);
      const big = json(files, 'conversas/Arquivo Morto/conversa.json');
      const nums = big.messages.map((m) => Number((m.text.match(/(\d+)$/) || [])[1]));
      const fx = await fixture(wa);
      const ok = job && job.chats[0].status === 'done' && big.messages.length === 5200 && nums.every((n, i) => n === i + 1);
      const path = mode === 'quebra' ? fx.dbPages === 2 && fx.storeLoads > 0 : fx.dbPages === 12 && fx.storeLoads === 0;
      check(`banco local, ${label}: 5.200 mensagens em ordem`, ok && path, { status: job && job.chats[0].status, n: big.messages.length, consultas: fx.dbPages, cargas: fx.storeLoads });
    }
  }

  // ── 15. Só o texto (rápido) ──
  if (want('texto')) {
    const { wa, panel } = await fresh();
    await selectChats(panel, ['Ana Souza', 'Família Silva']);
    await setFormats(panel, 'data-format', ['json', 'md']);
    await panel.click('[data-media="without"]');
    check('escolha "Só o texto (rápido)" marcada, com a dica', (await panel.getAttribute('[data-media="without"]', 'aria-checked')) === 'true' && /bem mais rápido/.test(await panel.textContent('#media-hint')), await panel.textContent('#media-hint'));
    await panel.selectOption('#pace', 'normal');
    await wa.bringToFront();
    const t0 = Date.now();
    await panel.click('#btn-export');
    const job = await waitJobEnd(panel, 120000);
    const secs = (Date.now() - t0) / 1000;
    const fx = await fixture(wa);
    check('só o texto: nenhuma mídia baixada', fx.downloads.length === 0 && fx.byId === 0, fx.downloads.length);
    const { files } = await zipOf(job);
    const ana = json(files, 'conversas/Ana Souza/conversa.json');
    const medias = ana.messages.filter((m) => m.media);
    check('só o texto: todas as mensagens, cada mídia no lugar como "não incluída"', ana.messages.length === 18 && medias.length > 0 && medias.every((m) => m.media.status === 'skipped') && !Object.keys(files).some((n) => n.includes('/midias/')), { n: ana.messages.length, medias: medias.map((m) => m.media.status) });
    check('só o texto: rápido mesmo no ritmo Normal', job.chats.every((c) => c.status === 'done') && secs < 25, { segundos: secs });
    check('só o texto: o Markdown diz "não incluída"', text(files, 'conversas/Ana Souza/conversa.md').includes('não incluída (opção desligada)'));
    // a escolha fica guardada para a próxima vez
    await panel.click('#btn-new');
    await panel.waitForSelector('#form-view:not([hidden])', { timeout: 20000 });
    await panel.reload();
    await panel.waitForSelector('[data-media="without"][aria-checked="true"]', { timeout: 10000 }).catch(() => null);
    check('a escolha "Só o texto" fica guardada', (await panel.getAttribute('[data-media="without"]', 'aria-checked')) === 'true');
    await panel.click('[data-media="with"]');
  }

  // ── 16. Mídias depois do texto: cancelar durante as mídias não corta a conversa ──
  if (want('midias')) {
    const { wa, panel } = await fresh();
    await selectChats(panel, ['Ana Souza']);
    await setFormats(panel, 'data-format', ['json']);
    await panel.click('[data-media="with"]');
    await panel.selectOption('#pace', 'calmo');
    await wa.bringToFront();
    await panel.click('#btn-export');
    const inMedia = await waitFor(async () => {
      const j = await jobOf(panel);
      return j && j.current && j.current.phase === 'media' && j.current.total ? j.current : null;
    }, 60000, 150);
    check('fase de mídias depois do texto, com "N de M"', inMedia && inMedia.total >= 5 && /baixando mídias \(\d+ de \d+\)/.test(await panel.textContent('#job-current')), { atual: inMedia, painel: await panel.textContent('#job-current') });
    await panel.click('#btn-cancel');
    await panel.click('#cancel-ok');
    const job = await waitJobEnd(panel, 60000);
    const c = job && job.chats[0];
    const { files } = await zipOf(job);
    const ana = json(files, 'conversas/Ana Souza/conversa.json');
    const cancelled = ana ? ana.messages.filter((m) => m.media && m.media.reason === 'cancelled') : [];
    check('cancelar nas mídias: a conversa sai inteira (18), não incompleta', job && job.endReason === 'cancelled' && c.status === 'done' && ana.messages.length === 18 && !ana.incomplete, c && [c.status, c.reason, ana && ana.messages.length]);
    check('as mídias que faltaram ficam registradas como canceladas', cancelled.length > 0 && /não baixada: a exportação foi cancelada antes/.test(text(files, 'relatorio.txt')), cancelled.length);
  }

  check('sem erros de console no painel', consoleErrors.length === 0, consoleErrors.slice(0, 5));
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} verificações passaram`);
  await ctx.close();
  process.exit(failed ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(2);
});
