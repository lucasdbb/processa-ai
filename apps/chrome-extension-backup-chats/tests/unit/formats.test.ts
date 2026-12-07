import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { escapeHtml, relPath, renderChatHtml, type ChatHeader } from '../../src/export/html';
import { renderChatJson } from '../../src/export/json';
import { labelsFor } from '../../src/export/labels';
import { safeName, UniqueNames, extensionFor, zipName } from '../../src/export/names';
import { chatXlsx, contactsCsv, contactsJson, contactsXlsx, csvSafe, toCsv, XLSX_CELL_LIMIT } from '../../src/export/tables';
import { buildTimeline, type Message } from '../../src/export/timeline';
import { mergeContacts } from '../../src/export/contacts';
import { msg, NOW } from './helpers';

const L = labelsFor('pt-BR');

function sampleMessages(): Message[] {
  return buildTimeline([
    msg({ order: 1, prePlain: '[09:00, 07/12/2026] Ana: ', text: 'Olá <b>tudo</b> bem? & "aspas"' }),
    msg({ order: 2, prePlain: '[09:01, 07/12/2026] Você: ', fromMe: true, text: '=HYPERLINK("http://x")' }),
    msg({ order: 3, time: '09:02', type: 'image', author: 'Ana', media: { status: 'saved', file: 'midias/imagem-0001.jpg', mime: 'image/jpeg', bytes: 10 } }),
    msg({ order: 4, time: '09:03', type: 'video', media: { status: 'not-loaded' } }),
    msg({ order: 5, prePlain: '[09:04, 07/12/2026] Ana: ', type: 'deleted', text: '' }),
    msg({ order: 6, kind: 'system', text: 'Ana mudou o nome do grupo <script>alert(1)</script>' }),
    msg({ order: 7, time: '09:05', type: 'document', media: { status: 'saved', file: 'midias/documento #1 ?.pdf', name: 'contrato final.pdf', mime: 'application/pdf' } }),
  ], { now: NOW, langHint: 'pt-BR', from: null, to: null }).messages;
}

const header: ChatHeader = {
  title: 'Grupo <Teste> & Cia', kind: 'group', phone: '', exportedAt: NOW, from: null, to: null, incomplete: true, total: 6,
};

describe('HTML da conversa', () => {
  const html = [...renderChatHtml(header, sampleMessages(), L, 'pt-BR')].join('');

  it('escapa todo texto vindo da conversa', () => {
    expect(html).toContain('Olá &lt;b&gt;tudo&lt;/b&gt; bem? &amp; &quot;aspas&quot;');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>');
    expect(html).toContain('<title>Grupo &lt;Teste&gt; &amp; Cia</title>');
  });
  it('proíbe scripts pela política de segurança do arquivo', () => {
    expect(html).toMatch(/Content-Security-Policy" content="script-src 'none'/);
  });
  it('aponta as mídias por caminho local relativo, com caracteres especiais codificados', () => {
    expect(html).toContain('<img src="midias/imagem-0001.jpg"');
    expect(html).toContain('href="midias/documento%20%231%20%3F.pdf"');
    expect(html).toContain('contrato final.pdf');
  });
  it('mídia que não veio aparece com o motivo', () => {
    expect(html).toContain('Vídeo: não carregada pelo WhatsApp Web');
  });
  it('mensagem apagada, aviso do sistema, separador de dia e aviso de incompleta', () => {
    expect(html).toContain('class="t del">Mensagem apagada');
    expect(html).toContain('<p class="sys">');
    expect(html).toContain('<div class="day"><span>07/12/2026</span></div>');
    expect(html).toContain('Esta conversa está incompleta: o motivo está no relatório');
  });
  it('autor colorido só em grupo e só em mensagens recebidas', () => {
    expect(html).toMatch(/<span class="a" style="color:#[0-9A-F]{6}">Ana<\/span>/);
    expect((html.match(/class="row out"/g) || []).length).toBe(1);
  });
  it('helpers', () => {
    expect(escapeHtml(`<'">&`)).toBe('&lt;&#39;&quot;&gt;&amp;');
    expect(relPath('midias/a b.jpg')).toBe('midias/a%20b.jpg');
  });
});

describe('JSON da conversa', () => {
  it('é JSON válido, com datas ISO e mídia', () => {
    const text = [...renderChatJson(header, sampleMessages(), { undated: 0 })].join('');
    const data = JSON.parse(text);
    expect(data.format).toBe('chat-backup/1');
    expect(data.chat.title).toBe('Grupo <Teste> & Cia');
    expect(data.messages).toHaveLength(7);
    expect(data.messages[0]).toMatchObject({ kind: 'msg', from_me: false, author: 'Ana', type: 'text' });
    expect(data.messages[0].timestamp).toMatch(/^2026-12-07T09:00:00[+-]\d\d:\d\d$/);
    expect(data.messages[2].media).toMatchObject({ status: 'saved', file: 'midias/imagem-0001.jpg' });
    expect(data.incomplete).toBe(true);
  });
  it('conversa vazia continua válida', () => {
    const data = JSON.parse([...renderChatJson({ ...header, total: 0 }, [])].join(''));
    expect(data.messages).toEqual([]);
  });
  it('conversa grande sai em vários pedaços', () => {
    const many = buildTimeline(Array.from({ length: 1200 }, (_, i) => msg({ order: i, prePlain: '[10:00, 07/12/2026] A: ', text: `m${i}` })),
      { now: NOW, langHint: 'pt-BR', from: null, to: null }).messages;
    const parts = [...renderChatJson(header, many)];
    expect(parts.length).toBeGreaterThan(3);
    expect(JSON.parse(parts.join('')).messages).toHaveLength(1200);
  });
});

describe('XLSX da conversa (SheetJS)', () => {
  it('cabeçalho, linhas e texto que parece fórmula continua texto', () => {
    const wb = XLSX.read(chatXlsx(sampleMessages(), L, 'pt-BR'), { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    expect(wb.SheetNames[0]).toBe('Mensagens');
    const rows = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1 });
    expect(rows[0]).toEqual(['Data', 'Hora', 'Data e hora (ISO)', 'Autor', 'Enviada por você', 'Tipo', 'Mensagem', 'Resposta a', 'Arquivo de mídia', 'Situação da mídia']);
    expect(rows).toHaveLength(8);
    expect(rows[2][3]).toBe('Você');
    expect(rows[2][6]).toBe('=HYPERLINK("http://x")');
    expect(ws.G3.t).toBe('s');
    expect(ws.G3.f).toBeUndefined();
    expect(rows[3][8]).toBe('midias/imagem-0001.jpg');
  });
  it('corta texto acima do limite do Excel e avisa', () => {
    const huge = buildTimeline([msg({ order: 1, prePlain: '[10:00, 07/12/2026] A: ', text: 'x'.repeat(40000) })],
      { now: NOW, langHint: 'pt-BR', from: null, to: null }).messages;
    const wb = XLSX.read(chatXlsx(huge, L, 'pt-BR'), { type: 'array' });
    const cell = String(wb.Sheets[wb.SheetNames[0]].G2.v);
    expect(cell.length).toBeLessThanOrEqual(XLSX_CELL_LIMIT);
    expect(cell).toContain('texto cortado');
  });
});

describe('contatos em XLSX, CSV e JSON', () => {
  const contacts = mergeContacts([
    { name: 'Ana Souza', phone: '5511987654321', source: 'Ana Souza', sourceKind: 'individual', role: '' },
    { name: '~Ana', phone: '5511987654321', source: 'Família', sourceKind: 'group', role: 'admin' },
    { name: '=cmd|"/C calc"!A0', phone: '5521999990000', source: 'Família', sourceKind: 'group', role: 'member' },
    { name: 'Carlos, "o chefe"', phone: '', source: 'Trabalho', sourceKind: 'group', role: 'member' },
  ]);

  it('XLSX com uma linha por telefone', () => {
    const wb = XLSX.read(contactsXlsx(contacts, L), { type: 'array' });
    const rows = XLSX.utils.sheet_to_json<string[]>(wb.Sheets[wb.SheetNames[0]], { header: 1 });
    expect(rows[0]).toEqual(['Nome', 'Telefone', 'Conversas de origem', 'Tipo de origem', 'Função no grupo']);
    const ana = rows.find((r) => r[1] === '+5511987654321')!;
    expect(ana).toEqual(['Ana Souza', '+5511987654321', 'Ana Souza; Família', 'individual e grupo', 'admin (Família)']);
  });
  it('CSV com BOM, aspas e proteção contra fórmula', () => {
    const csv = contactsCsv(contacts, L);
    expect(csv.startsWith('\uFEFF"Nome","Telefone",')).toBe(true);
    expect(csv).toContain('"\'=cmd|""/C calc""!A0","+5521999990000"');
    expect(csv).toContain('"Carlos, ""o chefe""","","Trabalho"');
    expect(csv).toContain('"+5511987654321"');
    expect(csv.endsWith('\r\n')).toBe(true);
  });
  it('csvSafe só mexe no que pode virar fórmula', () => {
    expect(csvSafe('=1+1')).toBe("'=1+1");
    expect(csvSafe('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvSafe('-2+3+cmd')).toBe("'-2+3+cmd");
    expect(csvSafe('+55 11 98765-4321')).toBe('+55 11 98765-4321');
    expect(csvSafe('Ana')).toBe('Ana');
    expect(toCsv([['a\nb', 'c']])).toBe('\uFEFF"a\nb","c"\r\n');
    // ponto e vírgula no nome não vira outra célula no Excel em português
    expect(toCsv([['x;=1+1', 'a']])).toBe('\uFEFF"x;=1+1","a"\r\n');
  });
  it('JSON de contatos', () => {
    const data = JSON.parse(contactsJson(contacts, NOW));
    expect(data.count).toBe(3);
    const ana = data.contacts.find((c: { phone: string }) => c.phone === '+5511987654321');
    expect(ana.source_kind).toBe('both');
    expect(ana.sources).toEqual([
      { chat: 'Ana Souza', kind: 'individual', role: null },
      { chat: 'Família', kind: 'group', role: 'admin' },
    ]);
  });
});

describe('nomes de arquivo', () => {
  it('sem caracteres proibidos, sem sair da pasta, sem nomes reservados', () => {
    expect(safeName('Ana/Bruno: "sócios"?')).toBe('Ana_Bruno_ _sócios__');
    expect(safeName('../../etc')).toBe('_.._etc');
    expect(safeName('CON')).toBe('_CON');
    expect(safeName('   ')).toBe('conversa');
    expect(safeName('\u202aGrupo\u202c')).toBe('Grupo');
    expect(Array.from(safeName('😀'.repeat(100))).length).toBe(80);
    // cortado no limite, não termina em ponto (o Windows tiraria e duas pastas se juntariam)
    expect(safeName(`${'a'.repeat(79)}.b`)).toBe('a'.repeat(79));
  });
  it('nomes repetidos ganham número', () => {
    const u = new UniqueNames();
    expect([u.take('Ana'), u.take('ana'), u.take('Ana')]).toEqual(['Ana', 'ana (2)', 'Ana (3)']);
  });
  it('extensão pelo tipo e nome do .zip', () => {
    expect(extensionFor('image/jpeg')).toBe('jpg');
    expect(extensionFor('audio/ogg; codecs=opus')).toBe('ogg');
    expect(extensionFor('application/x-desconhecido')).toBe('bin');
    expect(zipName('backup-chats', new Date(2026, 11, 7, 15, 30))).toBe('backup-chats-2026-12-07_15-30.zip');
  });
});
