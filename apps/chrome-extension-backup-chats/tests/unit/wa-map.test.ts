import { describe, expect, it } from 'vitest';
import { mapStoreMsg } from '../../src/shared/wa-map';
import type { StoreMsg } from '../../src/shared/store-types';
import { buildTimeline } from '../../src/export/timeline';
import { msg, NOW } from './helpers';

// Mensagens no formato que a ponte (src/page/bridge.ts) devolve. Dados inventados.
function sm(partial: Partial<StoreMsg>): StoreMsg {
  return {
    id: 'false_5511987654321@c.us_3EB0000000000001',
    t: Math.floor(new Date(2026, 11, 7, 14, 5, 9).getTime() / 1000),
    fromMe: false,
    type: 'chat',
    subtype: '',
    author: '',
    authorPhone: '',
    body: '',
    caption: '',
    filename: '',
    mime: '',
    size: 0,
    duration: 0,
    media: false,
    viewOnce: false,
    gif: false,
    quoted: '',
    quotedAuthor: '',
    quotedMe: false,
    lat: null,
    lng: null,
    loc: '',
    vcards: [],
    pollName: '',
    pollOptions: [],
    videoCall: false,
    recipients: [],
    selfAction: false,
    forwarded: false,
    edited: false,
    ...partial,
  };
}

describe('mensagens dos dados internos → itens da exportação', () => {
  it('texto com data exata (até os segundos), autor e número', () => {
    const item = mapStoreMsg(sm({ body: 'Oi, tudo bem?', author: 'Ana Souza', authorPhone: '5511987654321', forwarded: true, edited: true }), 3, 'pt-BR')!;
    expect(item).toMatchObject({ kind: 'msg', type: 'text', text: 'Oi, tudo bem?', author: 'Ana Souza', authorPhone: '5511987654321', order: 3, forwarded: true, edited: true });
    expect(new Date(item.ts!).getSeconds()).toBe(9);
    expect(item.key).toBe('false_5511987654321@c.us_3EB0000000000001');
  });

  it('mensagem sua não leva autor nem número', () => {
    const item = mapStoreMsg(sm({ fromMe: true, body: 'Recebido', author: 'x', authorPhone: '1' }), 1, 'pt-BR')!;
    expect(item.fromMe).toBe(true);
    expect(item.author).toBe('');
    expect(item.authorPhone).toBeUndefined();
  });

  it('tipos de mídia: a legenda vira o texto', () => {
    const t = (p: Partial<StoreMsg>) => mapStoreMsg(sm({ media: true, ...p }), 1, 'pt-BR')!;
    expect(t({ type: 'image', caption: 'Foto do documento' })).toMatchObject({ type: 'image', text: 'Foto do documento' });
    expect(t({ type: 'ptt' }).type).toBe('voice');
    expect(t({ type: 'audio' }).type).toBe('audio');
    expect(t({ type: 'ptv' }).type).toBe('video');
    expect(t({ type: 'video', gif: true }).type).toBe('gif');
    expect(t({ type: 'sticker' }).type).toBe('sticker');
    expect(t({ type: 'document', filename: 'contrato.pdf', caption: '' })).toMatchObject({ type: 'document', text: '' });
  });

  it('mensagem apagada, localização, contato e enquete', () => {
    expect(mapStoreMsg(sm({ type: 'revoked' }), 1, 'pt-BR')).toMatchObject({ type: 'deleted', text: '' });
    expect(mapStoreMsg(sm({ type: 'location', loc: 'Escritório', lat: -23.5, lng: -46.6 }), 1, 'pt-BR')!.text)
      .toBe('Escritório\nMapa: https://maps.google.com/?q=-23.5,-46.6');
    expect(mapStoreMsg(sm({ type: 'multi_vcard', vcards: ['Ana', 'Bruno'] }), 1, 'pt-BR')).toMatchObject({ type: 'contact', text: 'Ana, Bruno' });
    expect(mapStoreMsg(sm({ type: 'poll_creation', pollName: 'Almoço?', pollOptions: ['Sim', 'Não'] }), 1, 'pt-BR')!.text).toBe('Almoço?\n- Sim\n- Não');
  });

  it('resposta: autor da mensagem respondida (ou "Você") e o texto', () => {
    expect(mapStoreMsg(sm({ body: 'ok', quoted: 'Segue o contrato.', quotedAuthor: 'Ana Souza' }), 1, 'pt-BR')!.quoted).toBe('Ana Souza\nSegue o contrato.');
    expect(mapStoreMsg(sm({ body: 'ok', quoted: 'Combinado', quotedMe: true }), 1, 'pt-BR')!.quoted).toBe('Você\nCombinado');
    expect(mapStoreMsg(sm({ body: 'ok', quoted: 'Deal', quotedMe: true }), 1, 'en')!.quoted).toBe('You\nDeal');
  });

  it('avisos de grupo viram texto, em português e em inglês', () => {
    const g = (p: Partial<StoreMsg>, locale: 'pt-BR' | 'en' = 'pt-BR') => mapStoreMsg(sm({ type: 'gp2', author: 'Ana Souza', ...p }), 1, locale)!;
    const r = (...names: string[]) => names.map((name) => ({ name, me: false }));
    expect(g({ subtype: 'create', body: 'Família' })).toMatchObject({ kind: 'system', type: 'system', text: 'Ana Souza criou o grupo "Família"', author: '' });
    expect(g({ subtype: 'add', recipients: r('Bruno', 'Carla') }).text).toBe('Ana Souza adicionou Bruno e Carla');
    expect(g({ subtype: 'add', recipients: r('Ana Souza'), selfAction: true }).text).toBe('Ana Souza entrou no grupo');
    expect(g({ subtype: 'invite', author: 'Bruno Lima', recipients: r('Bruno Lima'), selfAction: true }).text).toBe('Bruno Lima entrou usando o link de convite deste grupo');
    expect(g({ subtype: 'remove', recipients: r('Bruno') }).text).toBe('Ana Souza removeu Bruno');
    expect(g({ subtype: 'remove', author: 'Bruno', recipients: r('Bruno'), selfAction: true }).text).toBe('Bruno saiu');
    expect(g({ subtype: 'leave', recipients: r('Carla') }).text).toBe('Carla saiu');
    expect(g({ subtype: 'promote', recipients: r('Bruno') }).text).toBe('Ana Souza tornou Bruno admin do grupo');
    expect(g({ subtype: 'demote', recipients: r('Bruno') }).text).toBe('Ana Souza tirou Bruno da função de admin');
    expect(g({ subtype: 'add', recipients: [{ name: '', me: true }] }).text).toBe('Ana Souza adicionou você');
    expect(g({ subtype: 'subject', body: 'Novo nome' }).text).toBe('Ana Souza mudou o nome do grupo para "Novo nome"');
    expect(g({ subtype: 'picture' }).text).toBe('Ana Souza mudou a imagem do grupo');
    expect(g({ subtype: 'announce', fromMe: true }).text).toBe('Você mudou as configurações do grupo');
    expect(g({ subtype: 'algo-novo' }).text).toBe('Aviso do grupo');
    expect(g({ subtype: 'add', recipients: r('Bob') }, 'en').text).toBe('Ana Souza added Bob');
    expect(g({ subtype: 'create', author: '' }, 'en').text).toBe('Someone created this group');
  });

  it('pessoa citada sem nome nem número continua contada (não vira "entrou" nem some)', () => {
    const g = (p: Partial<StoreMsg>, locale: 'pt-BR' | 'en' = 'pt-BR') => mapStoreMsg(sm({ type: 'gp2', author: 'Ana Souza', ...p }), 1, locale)!;
    const anon = { name: '', me: false };
    // antes: lista vazia depois do filtro = "Ana Souza entrou no grupo"
    expect(g({ subtype: 'add', recipients: [anon] }).text).toBe('Ana Souza adicionou alguém');
    expect(g({ subtype: 'remove', recipients: [anon] }).text).toBe('Ana Souza removeu alguém');
    expect(g({ subtype: 'add', recipients: [anon, anon, anon] }).text).toBe('Ana Souza adicionou 3 pessoas');
    expect(g({ subtype: 'add', recipients: [{ name: 'Bruno', me: false }, anon, anon] }).text).toBe('Ana Souza adicionou Bruno e mais 2 pessoas');
    expect(g({ subtype: 'add', recipients: [{ name: 'Bruno', me: false }, anon] }, 'en').text).toBe('Ana Souza added Bruno and 1 other');
    expect(g({ subtype: 'leave', recipients: [anon] }).text).toBe('Alguém saiu');
    // sem ninguém citado: não dá para dizer que o autor entrou ou saiu
    expect(g({ subtype: 'add', recipients: [] }).text).toBe('Ana Souza adicionou alguém');
    expect(g({ subtype: 'remove', recipients: [] }).text).toBe('Ana Souza removeu alguém');
    // nome igual ao do autor, mas a ponte diz que é outra pessoa (selfAction falso)
    expect(g({ subtype: 'add', recipients: [{ name: 'Ana Souza', me: false }] }).text).toBe('Ana Souza adicionou Ana Souza');
  });

  it('criptografia, chamada e mensagem ainda não recebida', () => {
    expect(mapStoreMsg(sm({ type: 'e2e_notification', subtype: 'encrypt' }), 1, 'pt-BR')!.text)
      .toBe('As mensagens e as ligações são protegidas com a criptografia de ponta a ponta.');
    // outros avisos técnicos de segurança não aparecem
    expect(mapStoreMsg(sm({ type: 'e2e_notification', subtype: 'identity' }), 1, 'pt-BR')).toBeNull();
    expect(mapStoreMsg(sm({ type: 'call_log', videoCall: true }), 1, 'pt-BR')).toMatchObject({ kind: 'system', text: 'Chamada de vídeo' });
    expect(mapStoreMsg(sm({ type: 'call_log' }), 1, 'en')!.text).toBe('Voice call');
    expect(mapStoreMsg(sm({ type: 'ciphertext' }), 1, 'pt-BR')).toMatchObject({ kind: 'msg', type: 'unknown' });
  });

  it('tipo desconhecido: usa o texto, se houver', () => {
    expect(mapStoreMsg(sm({ type: 'interactive', body: 'Escolha uma opção' }), 1, 'pt-BR')).toMatchObject({ type: 'text', text: 'Escolha uma opção' });
    expect(mapStoreMsg(sm({ type: 'tipo-novo' }), 1, 'pt-BR')).toMatchObject({ type: 'unknown', text: 'Mensagem de um tipo que esta versão não exporta' });
  });
});

describe('linha do tempo com a data exata dos dados internos', () => {
  it('a data exata vale mais que data-pre-plain-text e que o separador', () => {
    const exact = new Date(2026, 10, 3, 8, 7, 6).getTime();
    const tl = buildTimeline([
      msg({ order: 1, ts: exact, prePlain: '[10:00, 07/12/2026] Ana: ', text: 'a' }),
    ], { now: NOW, langHint: 'pt-BR', from: null, to: null });
    expect(tl.messages[0].date!.getTime()).toBe(exact);
    expect(tl.messages[0].author).toBe('Ana');
    expect(tl.undated).toBe(0);
  });

  it('período aplicado pela data exata', () => {
    const at = (d: number) => new Date(2026, 11, d, 12, 0).getTime();
    const tl = buildTimeline([
      msg({ order: 1, ts: at(1), text: 'fora' }),
      msg({ order: 2, ts: at(5), text: 'dentro', authorPhone: '5511', forwarded: true }),
    ], { now: NOW, langHint: 'pt-BR', from: '2026-12-02', to: null });
    expect(tl.messages.map((m) => m.text)).toEqual(['dentro']);
    expect(tl.messages[0]).toMatchObject({ authorPhone: '5511', forwarded: true });
    expect(tl.outOfRange).toBe(1);
  });
});
