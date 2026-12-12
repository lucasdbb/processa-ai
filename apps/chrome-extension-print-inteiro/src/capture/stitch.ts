// Contas da costura dos blocos. Puro, testado em Node.
//
// A imagem final é dividida em partes: cada parte é um canvas de no máximo 16.384 px de
// altura (limite de lado do canvas no Chrome é 32.767 px, e área de 268 milhões de px; com
// folga) e no máximo 25 milhões de pixels (~100 MB de memória por parte). Partes prontas
// viram PNG e saem da memória; no máximo duas ficam abertas ao mesmo tempo.

export const MAX_PART_H = 16384;
export const MAX_PART_AREA = 25_000_000;

/** Alturas das partes (px do dispositivo) para uma imagem `w` × `h`. */
export function partHeights(w: number, h: number, maxArea = MAX_PART_AREA, maxH = MAX_PART_H): number[] {
  if (w <= 0 || h <= 0) return [];
  const per = Math.max(1, Math.min(maxH, Math.floor(maxArea / w)));
  const out: number[] = [];
  for (let y = 0; y < h; y += per) out.push(Math.min(per, h - y));
  return out;
}

export interface PartSpan {
  index: number;
  top: number;
  h: number;
}

export function partSpans(heights: number[]): PartSpan[] {
  let top = 0;
  return heights.map((h, index) => {
    const s = { index, top, h };
    top += h;
    return s;
  });
}

/** Partes que um retângulo vertical [y, y+h) toca. */
export function spansTouching(spans: PartSpan[], y: number, h: number): PartSpan[] {
  return spans.filter((s) => s.top < y + h && s.top + s.h > y);
}

/**
 * Partes que já podem ser fechadas: as que terminam acima de tudo que ainda vai ser
 * desenhado (`futureTop`, px do dispositivo), com uma folga de `margin`.
 */
export function closableSpans(spans: PartSpan[], futureTop: number, margin: number): PartSpan[] {
  return spans.filter((s) => s.top + s.h <= futureTop - margin);
}

/** Arredonda um retângulo de px de CSS para px do dispositivo sem abrir frestas. */
export function toDevice(r: { sx: number; sy: number; sw: number; sh: number; dx: number; dy: number }, s: number) {
  const sx = Math.round(r.sx * s);
  const sy = Math.round(r.sy * s);
  const dx = Math.round(r.dx * s);
  const dy = Math.round(r.dy * s);
  return { sx, sy, sw: Math.round((r.sx + r.sw) * s) - sx, sh: Math.round((r.sy + r.sh) * s) - sy, dx, dy };
}
