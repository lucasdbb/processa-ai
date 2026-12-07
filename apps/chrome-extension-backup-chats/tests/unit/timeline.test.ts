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
});
