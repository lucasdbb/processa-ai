import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import * as XLSX from 'xlsx';
import { ExportJob } from '../../src/export/job';
import { ZipWriter } from '../../src/export/zip';
import { BlobSink } from '../../src/output/sink';
import type { ChatNotes } from '../../src/shared/protocol';
import type { ChatsRequest, ContactsRequest } from '../../src/shared/types';
import { divider, msg, NOW } from './helpers';

async function unzipBlob(blob: Blob): Promise<Record<string, Uint8Array>> {
  return unzipSync(new Uint8Array(await blob.arrayBuffer()));
}

const notes: ChatNotes = { unrendered: 0, olderLoads: 2, stop: 'top', scrolls: 10 };

function b64(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

describe('ZipWriter (fflate em fluxo)', () => {
  it('monta um .zip válido com nomes acentuados, texto e binário', async () => {
    const sink = new BlobSink(1024); // força vários Blobs internos
    const zip = new ZipWriter(sink);
    zip.addText('conversas/São João/conversa.html', ['<p>', 'olá', '</p>']);
    const big = new Uint8Array(3 * 1024 * 1024).map((_, i) => (i * 7) & 255);
    const entry = zip.begin('conversas/São João/midias/video-0001.mp4', false);
    for (let i = 0; i < big.length; i += 256 * 1024) entry.push(big.subarray(i, i + 256 * 1024));
    entry.end();
    await zip.finish();
    const files = await unzipBlob(sink.toBlob());
    expect(Object.keys(files).sort()).toEqual(['conversas/São João/conversa.html', 'conversas/São João/midias/video-0001.mp4']);
    expect(strFromU8(files['conversas/São João/conversa.html'])).toBe('<p>olá</p>');
    expect(files['conversas/São João/midias/video-0001.mp4']).toEqual(big);
  });

  it('marca os nomes como UTF-8 no cabeçalho do .zip (bit 11)', async () => {
    const sink = new BlobSink();
    const zip = new ZipWriter(sink);
    zip.addText('ção.txt', 'x');
    await zip.finish();
    const bytes = new Uint8Array(await sink.toBlob().arrayBuffer());
    // cabeçalho local: assinatura PK\3\4, flags nos bytes 6-7
    expect([bytes[0], bytes[1], bytes[2], bytes[3]]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    expect(bytes[7] & 0x08).toBe(0x08);
  });

  it('recusa caminhos perigosos, repetidos e dois arquivos abertos ao mesmo tempo', () => {
    const zip = new ZipWriter(new BlobSink());
    expect(() => zip.addText('../fora.txt', 'x')).toThrow(/inválido/);
    expect(() => zip.addText('/abs.txt', 'x')).toThrow(/inválido/);
    zip.addText('a.txt', 'x');
    expect(() => zip.addText('a.txt', 'y')).toThrow(/repetido/);
    zip.begin('b.bin', false);
    expect(() => zip.begin('c.bin', false)).toThrow(/aberto/);
  });
});

function chatsRequest(overrides: Partial<ChatsRequest> = {}): ChatsRequest {
  return {
    kind: 'chats',
    chats: [
      { key: 'Ana Souza@0', title: 'Ana Souza', dupIndex: 0, dupTotal: 1, unread: false, kind: 'individual', lastActivity: '14:05', offset: 0, source: 'dom' },
      { key: 'Família@1', title: 'Família', dupIndex: 0, dupTotal: 1, unread: true, kind: 'unknown', lastActivity: 'Ontem', offset: 72, source: 'dom' },
      { key: 'Trabalho/Escritório@2', title: 'Trabalho/Escritório', dupIndex: 0, dupTotal: 1, unread: false, kind: 'unknown', lastActivity: 'Ontem', offset: 144, source: 'dom' },
    ],
    formats: ['html', 'xlsx', 'json'],
    includeMedia: true,
    from: null,
    to: null,
    pace: 'normal',
    locale: 'pt-BR',
    ...overrides,
  };
}

describe('ExportJob: conversas', () => {
  it('uma pasta por conversa, mídias juntas, relatório e LEIA-ME', async () => {
    const job = new ExportJob(chatsRequest(), { id: 'j1', tabId: 7, now: () => NOW });
    job.handle({ t: 'hello', jobId: 'j1', langHint: 'pt-BR' });
    job.handle({ t: 'chat-begin', index: 0 });
    job.handle({ t: 'chat-meta', index: 0, kind: 'individual', phone: '5511987654321' });
    job.handle({ t: 'items', index: 0, items: [
      divider(1, 'HOJE'),
      msg({ key: 'a1', order: 2, prePlain: '[09:00, 07/12/2026] Ana Souza: ', text: 'Oi' }),
      msg({ key: 'a2', order: 3, time: '09:01', type: 'image', media: { status: 'saved', file: 'midias/imagem-0001.jpg', mime: 'image/jpeg' } }),
    ] });
    const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4, 5, 6]);
    expect(job.handle({ t: 'media', index: 0, file: 'midias/imagem-0001.jpg', mime: 'image/jpeg', seq: 0, last: false, b64: b64(png.subarray(0, 4)) })).toBeNull();
    expect(job.handle({ t: 'media', index: 0, file: 'midias/imagem-0001.jpg', mime: 'image/jpeg', seq: 1, last: true, b64: b64(png.subarray(4)) }))
      .toEqual({ t: 'media-ok', file: 'midias/imagem-0001.jpg', ok: true });
    job.handle({ t: 'items', index: 0, items: [msg({ key: 'a0', order: -3, prePlain: '[08:00, 06/12/2026] Ana Souza: ', text: 'mais antiga' })] });
    job.handle({ t: 'chat-end', index: 0, status: 'done', reason: '', notes });
    job.handle({ t: 'chat-begin', index: 1 });
    job.handle({ t: 'chat-end', index: 1, status: 'skipped', reason: 'unread', notes });
    job.handle({ t: 'chat-begin', index: 2 });
    job.handle({ t: 'chat-meta', index: 2, kind: 'group', phone: '' });
    job.handle({ t: 'items', index: 2, items: [msg({ key: 'g1', order: 1, prePlain: '[10:00, 07/12/2026] Bruno: ', text: 'Bom dia' })] });
    job.handle({ t: 'chat-end', index: 2, status: 'done', reason: '', notes });
    job.handle({ t: 'end', reason: 'done', detail: '' });
    const snap = job.snapshot();
    expect(snap.chats.map((c) => c.status)).toEqual(['done', 'skipped', 'done']);

    const { blob, filename, snapshot } = await job.finalize();
    expect(filename).toBe('backup-chats-2026-12-07_15-00.zip');
    expect(snapshot.state).toBe('done');
    expect(snapshot.endReason).toBe('done');
    const files = await unzipBlob(blob);
    expect(Object.keys(files).sort()).toEqual([
      'LEIA-ME.txt',
      'conversas/Ana Souza/conversa.html',
      'conversas/Ana Souza/conversa.json',
      'conversas/Ana Souza/conversa.xlsx',
      'conversas/Ana Souza/midias/imagem-0001.jpg',
      'conversas/Trabalho_Escritório/conversa.html',
      'conversas/Trabalho_Escritório/conversa.json',
      'conversas/Trabalho_Escritório/conversa.xlsx',
      'relatorio.json',
      'relatorio.txt',
    ]);
    expect(files['conversas/Ana Souza/midias/imagem-0001.jpg']).toEqual(png);
    const json = JSON.parse(strFromU8(files['conversas/Ana Souza/conversa.json']));
    expect(json.messages.map((m: { text: string }) => m.text)).toEqual(['mais antiga', 'Oi', '']);
    expect(json.chat.phone).toBe('5511987654321');
    const html = strFromU8(files['conversas/Ana Souza/conversa.html']);
    expect(html).toContain('src="midias/imagem-0001.jpg"');
    const wb = XLSX.read(files['conversas/Trabalho_Escritório/conversa.xlsx'], { type: 'array' });
    expect(XLSX.utils.sheet_to_json<string[]>(wb.Sheets[wb.SheetNames[0]], { header: 1 })[1][3]).toBe('Bruno');
    const report = strFromU8(files['relatorio.txt']);
    expect(report).toContain('Situação: concluída');
    expect(report).toContain('2. Família (pulada: tem mensagens não lidas');
    expect(report).toContain('3 mensagens');
    const reportJson = JSON.parse(strFromU8(files['relatorio.json']));
    expect(reportJson.chats[0]).toMatchObject({ status: 'done', media_saved: 1, messages: 3 });
  });

  it('cancelar no meio entrega o que já foi lido e marca a conversa como incompleta', async () => {
    const job = new ExportJob(chatsRequest(), { id: 'j2', tabId: 7, now: () => NOW });
    job.handle({ t: 'hello', jobId: 'j2', langHint: 'pt-BR' });
    job.handle({ t: 'chat-begin', index: 0 });
    job.handle({ t: 'items', index: 0, items: [msg({ key: 'x', order: 1, prePlain: '[09:00, 07/12/2026] Ana: ', text: 'lido' })] });
    // mídia pela metade (sem o último pedaço) não entra no .zip
    job.handle({ t: 'media', index: 0, file: 'midias/video-0001.mp4', mime: 'video/mp4', seq: 0, last: false, b64: b64(new Uint8Array([1, 2, 3])) });
    job.handle({ t: 'end', reason: 'cancelled', detail: '' });
    const { blob, snapshot } = await job.finalize();
    expect(snapshot.endReason).toBe('cancelled');
    expect(snapshot.chats.map((c) => c.status)).toEqual(['partial', 'pending', 'pending']);
    const files = await unzipBlob(blob);
    expect(files['conversas/Ana Souza/midias/video-0001.mp4']).toBeUndefined();
    expect(strFromU8(files['conversas/Ana Souza/conversa.html'])).toContain('Esta conversa está incompleta: o motivo está no relatório');
    expect(JSON.parse(strFromU8(files['conversas/Ana Souza/conversa.json'])).incomplete).toBe(true);
    expect(strFromU8(files['relatorio.txt'])).toContain('cancelada pelo usuário');
  });

  it('aba fechada antes de qualquer mensagem: a conversa do meio vira erro e o resto fica pendente', async () => {
    const job = new ExportJob(chatsRequest(), { id: 'j3', tabId: 7, now: () => NOW });
    job.handle({ t: 'hello', jobId: 'j3', langHint: 'pt-BR' });
    job.handle({ t: 'chat-begin', index: 0 });
    const { blob, snapshot } = await job.finalize('tab-closed');
    expect(snapshot.endReason).toBe('tab-closed');
    expect(snapshot.chats[0]).toMatchObject({ status: 'error', reason: 'tab-closed' });
    const files = await unzipBlob(blob);
    expect(Object.keys(files).sort()).toEqual(['LEIA-ME.txt', 'relatorio.json', 'relatorio.txt']);
    expect(strFromU8(files['relatorio.txt'])).toContain('a aba do WhatsApp Web foi fechada');
  });

  it('interface mudou: para, entrega o que estava completo e registra a parte não reconhecida', async () => {
    const job = new ExportJob(chatsRequest(), { id: 'j4', tabId: 7, now: () => NOW });
    job.handle({ t: 'hello', jobId: 'j4', langHint: 'pt-BR' });
    job.handle({ t: 'chat-begin', index: 0 });
    job.handle({ t: 'items', index: 0, items: [msg({ order: 1, prePlain: '[09:00, 07/12/2026] Ana: ', text: 'ok' })] });
    job.handle({ t: 'chat-end', index: 0, status: 'done', reason: '', notes });
    job.handle({ t: 'chat-begin', index: 2 });
    job.handle({ t: 'chat-end', index: 2, status: 'error', reason: 'interface-changed', notes });
    job.handle({ t: 'end', reason: 'interface-changed', detail: 'mensagens' });
    const { snapshot, blob } = await job.finalize();
    expect(snapshot.interfaceChanged).toBe('mensagens');
    const files = await unzipBlob(blob);
    expect(files['conversas/Ana Souza/conversa.html']).toBeDefined();
    expect(strFromU8(files['relatorio.txt'])).toContain('Detalhe técnico: mensagens');
  });

  it('só os formatos escolhidos e pedaço de mídia fora de ordem descartado', async () => {
    const job = new ExportJob(chatsRequest({ formats: ['json'] }), { id: 'j5', tabId: 7, now: () => NOW });
    job.handle({ t: 'hello', jobId: 'j5', langHint: 'pt-BR' });
    job.handle({ t: 'chat-begin', index: 0 });
    // pedaço fora de ordem: a resposta diz que a mídia NÃO entrou no .zip
    expect(job.handle({ t: 'media', index: 0, file: 'midias/imagem-0001.jpg', mime: 'image/jpeg', seq: 1, last: true, b64: b64(new Uint8Array([1])) }))
      .toEqual({ t: 'media-ok', file: 'midias/imagem-0001.jpg', ok: false, reason: 'out-of-order' });
    job.handle({ t: 'chat-end', index: 0, status: 'done', reason: '', notes });
    const files = await unzipBlob((await job.finalize('done')).blob);
    expect(Object.keys(files).filter((f) => f.startsWith('conversas/'))).toEqual(['conversas/Ana Souza/conversa.json']);
  });
});

describe('ExportJob: contatos', () => {
  it('junta repetidos entre conversas e grava os quatro formatos', async () => {
    const request: ContactsRequest = {
      kind: 'contacts',
      chats: chatsRequest().chats,
      formats: ['xlsx', 'csv', 'json', 'vcf'],
      pace: 'normal',
      locale: 'pt-BR',
    };
    const job = new ExportJob(request, { id: 'c1', tabId: 7, now: () => NOW });
    job.handle({ t: 'hello', jobId: 'c1', langHint: 'pt-BR' });
    job.handle({ t: 'chat-begin', index: 0 });
    job.handle({ t: 'contacts', index: 0, contacts: [{ name: 'Ana Souza', phone: '5511987654321', source: 'Ana Souza', sourceKind: 'individual', role: '' }] });
    job.handle({ t: 'chat-end', index: 0, status: 'done', reason: '', notes });
    job.handle({ t: 'chat-begin', index: 2 });
    job.handle({ t: 'contacts', index: 2, contacts: [
      { name: '~Ana', phone: '5511987654321', source: 'Trabalho/Escritório', sourceKind: 'group', role: 'admin' },
      { name: 'Carlos', phone: '', source: 'Trabalho/Escritório', sourceKind: 'group', role: 'member' },
    ] });
    job.handle({ t: 'chat-end', index: 2, status: 'done', reason: '', notes });
    const { blob, filename } = await job.finalize('done');
    expect(filename).toBe('contatos-chats-2026-12-07_15-00.zip');
    const files = await unzipBlob(blob);
    expect(Object.keys(files).sort()).toEqual(['contatos.csv', 'contatos.json', 'contatos.vcf', 'contatos.xlsx', 'relatorio.json', 'relatorio.txt']);
    const json = JSON.parse(strFromU8(files['contatos.json']));
    expect(json.count).toBe(2);
    expect(strFromU8(files['contatos.vcf']).match(/BEGIN:VCARD/g)).toHaveLength(1);
    const report = strFromU8(files['relatorio.txt']);
    expect(report).toContain('Contatos exportados (repetidos juntados): 2');
    expect(report).toContain('1 sem número visível');
    expect(report).toContain('1 ficaram fora do VCF');
  });
});

describe('ExportJob: nada exportado, origem da leitura e detalhe técnico', () => {
  it('todas as conversas puladas ou com erro: resultado vazio, sem .zip para baixar', async () => {
    const job = new ExportJob(chatsRequest(), { id: 'e1', tabId: 7, now: () => NOW });
    job.handle({ t: 'hello', jobId: 'e1', langHint: 'pt-BR' });
    job.handle({ t: 'chat-begin', index: 0 });
    job.handle({ t: 'chat-end', index: 0, status: 'skipped', reason: 'became-unread', notes });
    job.handle({ t: 'chat-begin', index: 1 });
    job.handle({ t: 'chat-end', index: 1, status: 'error', reason: 'not-opened', notes, detail: 'tela:clique-sem-efeito' });
    const result = await job.finalize('done');
    expect(result.empty).toBe(true);
    expect(result.snapshot.empty).toBe(true);
    expect(result.snapshot.chats[1].detail).toBe('tela:clique-sem-efeito');
  });

  it('uma conversa exportada: não está vazio', async () => {
    const job = new ExportJob(chatsRequest(), { id: 'e2', tabId: 7, now: () => NOW });
    job.handle({ t: 'chat-begin', index: 0 });
    job.handle({ t: 'items', index: 0, items: [msg({ key: 'x', order: 1, ts: NOW.getTime(), text: 'oi' })] });
    job.handle({ t: 'chat-end', index: 0, status: 'done', reason: '', notes });
    const result = await job.finalize('done');
    expect(result.empty).toBe(false);
    expect(result.snapshot.empty).toBeUndefined();
  });

  it('relatório diz como cada conversa foi lida e o detalhe técnico dos erros', async () => {
    const request = chatsRequest();
    request.chats = request.chats.map((c, i) => ({ ...c, source: i === 2 ? 'dom' : 'store', id: i === 2 ? undefined : `55119${i}@c.us` }));
    const job = new ExportJob(request, { id: 'e3', tabId: 7, now: () => NOW });
    job.handle({ t: 'chat-begin', index: 0 });
    job.handle({ t: 'chat-meta', index: 0, kind: 'individual', phone: '5511987654321', source: 'store' });
    job.handle({ t: 'items', index: 0, items: [msg({ key: 'a', order: 1, ts: NOW.getTime(), text: 'oi', authorPhone: '5511987654321' })] });
    job.handle({ t: 'chat-end', index: 0, status: 'done', reason: '', notes });
    job.handle({ t: 'chat-begin', index: 1 });
    job.handle({ t: 'chat-end', index: 1, status: 'error', reason: 'error', notes, detail: 'sem-resposta:load' });
    job.handle({ t: 'chat-begin', index: 2 });
    job.handle({ t: 'chat-meta', index: 2, kind: 'group', phone: '', source: 'dom' });
    job.handle({ t: 'items', index: 2, items: [msg({ key: 'g', order: 1, prePlain: '[10:00, 07/12/2026] Bruno: ', text: 'Bom dia' })] });
    job.handle({ t: 'chat-end', index: 2, status: 'done', reason: '', notes, detail: 'dados-internos:sem-carregador' });
    const { blob } = await job.finalize('done');
    const files = await unzipBlob(blob);
    const report = strFromU8(files['relatorio.txt']);
    expect(report).toContain('Leitura: pelos dados do WhatsApp Web e, nas conversas indicadas, pela tela');
    expect(report).toContain('3. Trabalho/Escritório (exportada · lida pela tela)');
    expect(report).toContain('   Detalhe técnico: dados-internos:sem-carregador');
    expect(report).toContain('   Detalhe técnico: sem-resposta:load');
    const json = JSON.parse(strFromU8(files['relatorio.json']));
    expect(json.chats.map((c: { source: string }) => c.source)).toEqual(['store', 'store', 'dom']);
    const ana = JSON.parse(strFromU8(files['conversas/Ana Souza/conversa.json']));
    expect(ana.messages[0].author_phone).toBe('5511987654321');
  });

  it('grupo pelos dados internos: autor desconhecido não vira o da mensagem anterior', async () => {
    const request = chatsRequest();
    request.chats = request.chats.map((c, i) => ({ ...c, source: 'store', id: `12036${i}@g.us` }));
    const job = new ExportJob(request, { id: 'e5', tabId: 7, now: () => NOW });
    job.handle({ t: 'chat-begin', index: 0 });
    job.handle({ t: 'chat-meta', index: 0, kind: 'group', phone: '', source: 'store' });
    job.handle({ t: 'items', index: 0, items: [
      msg({ key: 'g1', order: 1, ts: NOW.getTime() - 60000, author: 'Ana', text: 'oi' }),
      msg({ key: 'g2', order: 2, ts: NOW.getTime(), author: '', text: 'de outra pessoa' }),
    ] });
    job.handle({ t: 'chat-end', index: 0, status: 'done', reason: '', notes });
    const files = await unzipBlob((await job.finalize('done')).blob);
    const conv = JSON.parse(strFromU8(files['conversas/Ana Souza/conversa.json']));
    expect(conv.messages.map((m: { author: string }) => m.author)).toEqual(['Ana', 'Contato sem nome']);
  });

  it('início não confirmado sai como incompleta, com o motivo no relatório; motivo da mídia no JSON', async () => {
    const request = chatsRequest();
    request.chats = request.chats.map((c, i) => ({ ...c, source: 'store', id: `55119${i}@c.us` }));
    const job = new ExportJob(request, { id: 'e6', tabId: 7, now: () => NOW });
    job.handle({ t: 'chat-begin', index: 0 });
    job.handle({ t: 'chat-meta', index: 0, kind: 'individual', phone: '5511987654321', source: 'store' });
    job.handle({ t: 'items', index: 0, items: [
      msg({ key: 'm1', order: 1, ts: NOW.getTime(), type: 'image', media: { status: 'not-loaded', reason: 'download-slow' } }),
    ] });
    job.handle({ t: 'chat-end', index: 0, status: 'partial', reason: 'unconfirmed', notes: { ...notes, stop: 'unconfirmed', unreadable: 2 } });
    const { blob, snapshot } = await job.finalize('done');
    expect(snapshot.chats[0].status).toBe('partial');
    const files = await unzipBlob(blob);
    const report = strFromU8(files['relatorio.txt']);
    expect(report).toContain('exportada pela metade: o WhatsApp Web parou de trazer mensagens antigas sem confirmar que chegou ao início da conversa');
    expect(report).toContain('o WhatsApp Web não confirmou que não há mensagens mais antigas');
    expect(report).toContain('2 mensagens que os dados do WhatsApp Web não deixaram ler');
    expect(report).toContain('o download pelo WhatsApp Web demorou demais');
    const json = JSON.parse(strFromU8(files['relatorio.json']));
    expect(json.chats[0].media_missing[0].reason).toBe('download-slow');
  });

  it('só dados internos: relatório diz que as conversas não foram abertas', async () => {
    const request = chatsRequest();
    request.chats = request.chats.map((c, i) => ({ ...c, source: 'store', id: `55119${i}@c.us` }));
    const job = new ExportJob(request, { id: 'e4', tabId: 7, now: () => NOW });
    job.handle({ t: 'chat-begin', index: 0 });
    job.handle({ t: 'items', index: 0, items: [msg({ key: 'a', order: 1, ts: NOW.getTime(), text: 'oi' })] });
    job.handle({ t: 'chat-end', index: 0, status: 'done', reason: '', notes });
    const { blob } = await job.finalize('done');
    const report = strFromU8((await unzipBlob(blob))['relatorio.txt']);
    expect(report).toContain('Leitura: pelos dados do WhatsApp Web, sem abrir as conversas');
  });
});
