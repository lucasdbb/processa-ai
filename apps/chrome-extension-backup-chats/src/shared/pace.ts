// Ritmo humano de leitura. Rolar a conversa para cima faz o WhatsApp Web buscar
// mensagens antigas; as pausas abaixo limitam a velocidade dessas buscas.

import type { PaceName } from './types';

export interface Pace {
  /** Pausa entre uma rolagem e outra dentro da conversa (só desenho da tela). */
  step: number;
  /** Espera no topo da conversa, enquanto o WhatsApp carrega mensagens antigas. */
  older: number;
  /** Pausa entre uma conversa e a próxima. */
  between: number;
}

export const PACES: Record<PaceName, Pace> = {
  calmo: { step: 900, older: 3500, between: 4000 },
  normal: { step: 550, older: 2200, between: 2500 },
  rapido: { step: 300, older: 1300, between: 1500 },
};

/** Varia a pausa em ±20% para não ter um ritmo de máquina. */
export function jitter(ms: number): number {
  return Math.round(ms * (0.8 + Math.random() * 0.4));
}

/** No máximo quantas buscas de mensagens antigas por minuto, em cada ritmo. */
export function olderLoadsPerMinute(name: PaceName): number {
  return Math.floor(60000 / PACES[name].older);
}
