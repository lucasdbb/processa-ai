import { describe, expect, it } from 'vitest';
import { buildTimeline, reachedBefore } from '../../src/export/timeline';
import { divider, msg, NOW } from './helpers';

const base = { now: NOW, langHint: 'pt-BR', from: null, to: null };

describe('linha do tempo', () => {
  it('ordena pela posição na conversa, não pela ordem de leitura', () => {
    // a leitura sobe a conversa: as mais antigas chegam por último, com ordem menor
    const tl = buildTimeline([
      msg({ order: 10, prePlain: '[10:00, 07/12/2026] Ana: ', text: 'terceira' }),
      msg({ order: -5, prePlain: '[09:00, 06/12/2026] Ana: ', text: 'primeira' }),
      msg({ order: 2.5, prePlain: '[09:30, 07/12/2026] Ana: ', text: 'segunda' }),
    ], base);
    expect(tl.messages.map((m) => m.text)).toEqual(['primeira', 'segunda', 'terceira']);
    expect(tl.first!.getDate()).toBe(6);
    expect(tl.last!.getHours()).toBe(10);
  });

  it('mensagem sem data-pre-plain-text pega o dia do separador acima e a hora do balão', () => {
    const tl = buildTimeline([
      divider(1, 'ONTEM'),
      msg({ order: 2, time: '21:40', type: 'image' }),
      divider(3, 'HOJE'),
      msg({ order: 4, time: '08:15', type: 'sticker' }),
    ], base);
    const [a, b] = tl.messages;
    expect([a.date!.getDate(), a.date!.getHours(), a.date!.getMinutes()]).toEqual([6, 21, 40]);
    expect([b.date!.getDate(), b.date!.getHours()]).toEqual([7, 8]);
    expect(tl.undated).toBe(0);
  });

  it('separador relativo lido antes da meia-noite mantém o dia em que foi lido', () => {
    // "HOJE" lido em 06/12 às 23:59; a exportação termina depois da meia-noite (NOW = 07/12)
    const tl = buildTimeline([
      { ...divider(1, 'HOJE'), day: '2026-12-06' },
      msg({ order: 2, time: '23:58', type: 'image' }),
    ], base);
    expect(tl.messages[0].date!.getDate()).toBe(6);
  });

  it('data-pre-plain-text vale mais que o separador e dá o autor', () => {
    const tl = buildTimeline([
      divider(1, 'HOJE'),
      msg({ order: 2, prePlain: '[23:59, 01/12/2026] Bruno: ', text: 'x' }),
    ], base);
    expect(tl.messages[0].date!.getDate()).toBe(1);
    expect(tl.messages[0].author).toBe('Bruno');
  });

  it('datas em inglês (mês/dia) pelo idioma da página', () => {
    const tl = buildTimeline([msg({ order: 1, prePlain: '[2:05 PM, 12/1/2026] John: ' })], { ...base, langHint: 'en-US' });
    expect([tl.messages[0].date!.getMonth(), tl.messages[0].date!.getDate(), tl.messages[0].date!.getHours()]).toEqual([11, 1, 14]);
  });

  it('sem separador nem data: conta como sem data e mantém a hora exibida', () => {
    const tl = buildTimeline([msg({ order: 1, time: '10:00' })], base);
    expect(tl.undated).toBe(1);
    expect(tl.messages[0].date).toBeNull();
    expect(tl.messages[0].timeText).toBe('10:00');
  });

  it('período: só o que está entre as datas (dias inteiros, horário local)', () => {
    const items = [
      msg({ order: 1, prePlain: '[23:59, 30/11/2026] A: ', text: 'antes' }),
      msg({ order: 2, prePlain: '[00:00, 01/12/2026] A: ', text: 'início' }),
      msg({ order: 3, prePlain: '[23:59, 05/12/2026] A: ', text: 'fim' }),
      msg({ order: 4, prePlain: '[00:00, 06/12/2026] A: ', text: 'depois' }),
      msg({ order: 5, time: '10:00', text: 'sem data' }),
    ];
    const tl = buildTimeline(items, { ...base, from: '2026-12-01', to: '2026-12-05' });
    expect(tl.messages.map((m) => m.text)).toEqual(['início', 'fim']);
    expect(tl.outOfRange).toBe(3);
  });

  it('avisos do sistema ficam na linha do tempo, separadores não', () => {
    const tl = buildTimeline([
      divider(1, 'HOJE'),
      msg({ order: 2, kind: 'system', text: 'Ana criou o grupo' }),
    ], base);
    expect(tl.messages).toHaveLength(1);
    expect(tl.messages[0].kind).toBe('system');
  });

  it('reachedBefore: a leitura já passou do início do período?', () => {
    const items = [msg({ order: 1, prePlain: '[10:00, 30/11/2026] A: ' })];
    expect(reachedBefore(items, '2026-12-01', { now: NOW, langHint: 'pt-BR' })).toBe(true);
    expect(reachedBefore(items, '2026-11-30', { now: NOW, langHint: 'pt-BR' })).toBe(false);
    expect(reachedBefore(items, null, { now: NOW, langHint: 'pt-BR' })).toBe(false);
  });
});

import { fillAuthors } from '../../src/export/timeline';

describe('autor das mensagens sem nome na tela', () => {
  const opts = { now: NOW, langHint: 'pt-BR', from: null, to: null };
  it('em grupo herda o autor da mensagem anterior da mesma sequência', () => {
    const tl = buildTimeline([
      msg({ order: 1, author: 'Ana', time: '10:00' }),
      msg({ order: 2, time: '10:01', type: 'image' }),
      msg({ order: 3, fromMe: true, time: '10:02' }),
      msg({ order: 4, time: '10:03' }),
    ], opts);
    expect(fillAuthors(tl.messages, 'group', 'Família').map((m) => m.author)).toEqual(['Ana', 'Ana', '', '']);
  });
  it('em conversa individual é o nome da conversa', () => {
    const tl = buildTimeline([msg({ order: 1, time: '10:00' }), msg({ order: 2, fromMe: true, time: '10:01' })], opts);
    expect(fillAuthors(tl.messages, 'individual', 'Ana Souza').map((m) => m.author)).toEqual(['Ana Souza', '']);
  });
  it('pelos dados internos não herda: sem nome lá, o autor é desconhecido', () => {
    const at = (min: number) => new Date(2026, 11, 7, 10, min).getTime();
    const tl = buildTimeline([
      msg({ order: 1, author: 'Ana', ts: at(0) }),
      msg({ order: 2, ts: at(1) }), // outra pessoa, sem nome nem número nos dados
    ], opts);
    expect(fillAuthors(tl.messages, 'group', 'Família', false).map((m) => m.author)).toEqual(['Ana', '']);
    // em conversa individual continua sendo a conversa
    const ind = buildTimeline([msg({ order: 1, ts: at(0) })], opts);
    expect(fillAuthors(ind.messages, 'individual', 'Ana Souza', false)[0].author).toBe('Ana Souza');
  });
});

describe('ordem das mensagens lidas pelos dados internos', () => {
  const opts = { now: NOW, langHint: 'pt-BR', from: null, to: null };
  const at = (h: number, min: number, s = 0) => new Date(2026, 11, 7, h, min, s).getTime();
  it('a data exata manda, mesmo quando a posição veio de uma página "mais antiga"', () => {
    // a mensagem das 10:30 chegou numa leitura de antigas (posição -5), mas é mais nova que a das 10:00
    const tl = buildTimeline([
      msg({ key: 'a', order: 0, ts: at(10, 0), text: 'A' }),
      msg({ key: 'b', order: 1, ts: at(11, 0), text: 'B' }),
      msg({ key: 'x', order: -5, ts: at(10, 30), text: 'X' }),
      msg({ key: 'y', order: -4, ts: at(9, 0), text: 'Y' }),
    ], opts);
    expect(tl.messages.map((m) => m.text)).toEqual(['Y', 'A', 'X', 'B']);
    expect(tl.first!.getHours()).toBe(9);
    expect(tl.last!.getHours()).toBe(11);
  });
  it('mesmo segundo segue a posição; item sem data fica junto do anterior', () => {
    const tl = buildTimeline([
      msg({ key: 'p', order: 1, ts: at(10, 0, 5), text: '1' }),
      msg({ key: 'q', order: 2, ts: at(10, 0, 5), text: '2' }),
      msg({ key: 'r', order: 3, text: '3 (sem data)' }),
      msg({ key: 's', order: 4, ts: at(10, 1), text: '4' }),
    ], opts);
    expect(tl.messages.map((m) => m.text)).toEqual(['1', '2', '3 (sem data)', '4']);
  });
  it('pela tela (sem data exata) a ordem continua a da leitura', () => {
    const tl = buildTimeline([
      msg({ key: 'a', order: 2, time: '09:00', text: 'segunda' }),
      msg({ key: 'b', order: 1, time: '10:00', text: 'primeira' }),
    ], opts);
    expect(tl.messages.map((m) => m.text)).toEqual(['primeira', 'segunda']);
  });
});
