// Dados falsos para os testes. Nenhum dado real de conversa ou contato.
import type { RawItem } from '../../src/shared/types';

let seq = 0;

export function msg(partial: Partial<RawItem> & { order: number }): RawItem {
  return {
    key: partial.key || `m${++seq}`,
    kind: 'msg',
    fromMe: false,
    author: '',
    time: '',
    prePlain: '',
    text: '',
    type: 'text',
    quoted: '',
    ...partial,
  };
}

export function divider(order: number, text: string): RawItem {
  return msg({ key: `div:${text}:${order}`, order, kind: 'divider', text });
}

export const NOW = new Date(2026, 11, 7, 15, 0); // segunda-feira, 07/12/2026 15:00
