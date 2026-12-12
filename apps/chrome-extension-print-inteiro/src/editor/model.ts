// Modelo do editor: operações vetoriais sobre a imagem, desfazer/refazer e corte. Puro,
// testado em Node.
//
// Todas as coordenadas são em pixels da imagem ORIGINAL inteira (todas as partes juntas,
// y de 0 até a altura total). O corte é guardado também em coordenadas originais; um
// corte novo é feito dentro do corte atual. Assim, desenhar, cortar e desfazer nunca
// precisam converter as operações anteriores.

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Tool = 'crop' | 'blur' | 'pixelate' | 'arrow' | 'rect' | 'ellipse' | 'line' | 'text';

export type Op =
  | { type: 'rect' | 'ellipse'; x: number; y: number; w: number; h: number; color: string; width: number }
  | { type: 'line' | 'arrow'; x1: number; y1: number; x2: number; y2: number; color: string; width: number }
  | { type: 'text'; x: number; y: number; text: string; color: string; size: number }
  | { type: 'blur'; x: number; y: number; w: number; h: number; radius: number }
  | { type: 'pixelate'; x: number; y: number; w: number; h: number; block: number }
  | { type: 'crop'; x: number; y: number; w: number; h: number };

/** Menor lado aceito para corte e áreas de desfoque/pixelização. */
export const MIN_SIZE = 4;

export function normRect(x1: number, y1: number, x2: number, y2: number): Rect {
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
}

export function intersect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const r = Math.min(a.x + a.w, b.x + b.w);
  const btm = Math.min(a.y + a.h, b.y + b.h);
  if (r <= x || btm <= y) return null;
  return { x, y, w: r - x, h: btm - y };
}

export function roundRect(r: Rect): Rect {
  const x = Math.round(r.x);
  const y = Math.round(r.y);
  return { x, y, w: Math.round(r.x + r.w) - x, h: Math.round(r.y + r.h) - y };
}

/** Corte em vigor: o último corte da lista, ou a imagem inteira. */
export function cropOf(ops: Op[], W: number, H: number): Rect {
  for (let i = ops.length - 1; i >= 0; i--) {
    const o = ops[i];
    if (o.type === 'crop') return { x: o.x, y: o.y, w: o.w, h: o.h };
  }
  return { x: 0, y: 0, w: W, h: H };
}

/** Corte novo dentro do corte atual (null se ficar pequeno demais). */
export function makeCrop(ops: Op[], r: Rect, W: number, H: number): Op | null {
  const cur = cropOf(ops, W, H);
  const inside = intersect(roundRect(r), cur);
  if (!inside || inside.w < MIN_SIZE || inside.h < MIN_SIZE) return null;
  return { type: 'crop', ...inside };
}

/** Caixa que a operação ocupa (com a espessura do traço). */
export function opBounds(op: Op): Rect {
  switch (op.type) {
    case 'rect':
    case 'ellipse': {
      const m = op.width;
      return { x: op.x - m, y: op.y - m, w: op.w + 2 * m, h: op.h + 2 * m };
    }
    case 'line':
    case 'arrow': {
      const m = op.width * (op.type === 'arrow' ? 5 : 1) + 2;
      const r = normRect(op.x1, op.y1, op.x2, op.y2);
      return { x: r.x - m, y: r.y - m, w: r.w + 2 * m, h: r.h + 2 * m };
    }
    case 'text': {
      const m = op.size / 4;
      return { x: op.x - m, y: op.y - m, w: op.text.length * op.size * 0.7 + 2 * m, h: op.size * 1.4 + 2 * m };
    }
    default:
      return { x: op.x, y: op.y, w: op.w, h: op.h };
  }
}

/** Margem de leitura que desfoque e pixelização precisam além da área visível. */
export function effectMargin(ops: Op[]): number {
  let m = 0;
  for (const o of ops) {
    if (o.type === 'blur') m += Math.ceil(o.radius * 3);
    else if (o.type === 'pixelate') m += o.block;
  }
  return Math.min(600, m);
}

/** Desfazer e refazer. */
export class History {
  ops: Op[] = [];
  private redoStack: Op[] = [];

  push(op: Op) {
    this.ops.push(op);
    this.redoStack = [];
  }

  undo(): boolean {
    const op = this.ops.pop();
    if (!op) return false;
    this.redoStack.push(op);
    return true;
  }

  redo(): boolean {
    const op = this.redoStack.pop();
    if (!op) return false;
    this.ops.push(op);
    return true;
  }

  get canUndo() {
    return this.ops.length > 0;
  }

  get canRedo() {
    return this.redoStack.length > 0;
  }

  clear() {
    this.ops = [];
    this.redoStack = [];
  }
}

/** Cor de contorno legível sobre a cor do texto (preto em cores claras, branco nas escuras). */
export function haloFor(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return 'rgba(0,0,0,0.6)';
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.4 ? 'rgba(0,0,0,0.65)' : 'rgba(255,255,255,0.85)';
}
