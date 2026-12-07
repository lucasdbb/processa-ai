// Desenho do editor: monta uma região da imagem (com as operações aplicadas) num canvas,
// em qualquer escala. A tela só desenha a região visível; salvar desenha a imagem inteira
// em faixas, na escala 1. Imagens muito altas nunca são abertas inteiras na memória.

import { effectMargin, haloFor, intersect, type Op, type Rect } from './model';

export interface PartSource {
  index: number;
  top: number;
  w: number;
  h: number;
}

/** Guarda poucas partes decodificadas (cada uma pode ter ~100 MB). */
export class BitmapCache {
  private map = new Map<number, Promise<ImageBitmap>>();

  constructor(
    private load: (index: number) => Promise<Blob>,
    private max = 2,
  ) {}

  get(index: number): Promise<ImageBitmap> {
    const have = this.map.get(index);
    if (have) {
      this.map.delete(index);
      this.map.set(index, have);
      return have;
    }
    const p = this.load(index).then((b) => createImageBitmap(b));
    this.map.set(index, p);
    while (this.map.size > this.max) {
      const [k, old] = this.map.entries().next().value as [number, Promise<ImageBitmap>];
      this.map.delete(k);
      void old.then((b) => b.close()).catch(() => undefined);
    }
    return p;
  }

  clear() {
    for (const p of this.map.values()) void p.then((b) => b.close()).catch(() => undefined);
    this.map.clear();
  }
}

type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

function drawArrowHead(ctx: Ctx, x1: number, y1: number, x2: number, y2: number, size: number) {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const spread = (28 * Math.PI) / 180;
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - size * Math.cos(a - spread), y2 - size * Math.sin(a - spread));
  ctx.lineTo(x2 - size * Math.cos(a + spread), y2 - size * Math.sin(a + spread));
  ctx.closePath();
  ctx.fill();
}

/**
 * Aplica uma operação no canvas. (ox, oy) = ponto da imagem original no canto superior
 * esquerdo do canvas; s = pixels do canvas por pixel da imagem.
 */
export function applyOp(canvas: OffscreenCanvas, op: Op, ox: number, oy: number, s: number): void {
  const ctx = canvas.getContext('2d')!;
  const X = (x: number) => (x - ox) * s;
  const Y = (y: number) => (y - oy) * s;
  ctx.save();
  switch (op.type) {
    case 'rect':
      ctx.strokeStyle = op.color;
      ctx.lineWidth = op.width * s;
      ctx.lineJoin = 'round';
      ctx.strokeRect(X(op.x), Y(op.y), op.w * s, op.h * s);
      break;
    case 'ellipse':
      ctx.strokeStyle = op.color;
      ctx.lineWidth = op.width * s;
      ctx.beginPath();
      ctx.ellipse(X(op.x + op.w / 2), Y(op.y + op.h / 2), Math.max(0.5, (op.w * s) / 2), Math.max(0.5, (op.h * s) / 2), 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case 'line':
    case 'arrow': {
      ctx.strokeStyle = op.color;
      ctx.fillStyle = op.color;
      ctx.lineWidth = op.width * s;
      ctx.lineCap = 'round';
      const head = Math.max(10, op.width * 4) * s;
      let x2 = X(op.x2);
      let y2 = Y(op.y2);
      if (op.type === 'arrow') {
        // a linha para antes da ponta, para a ponta ficar fina
        const a = Math.atan2(y2 - Y(op.y1), x2 - X(op.x1));
        drawArrowHead(ctx, X(op.x1), Y(op.y1), x2, y2, head);
        x2 -= Math.cos(a) * head * 0.6;
        y2 -= Math.sin(a) * head * 0.6;
      }
      ctx.beginPath();
      ctx.moveTo(X(op.x1), Y(op.y1));
      ctx.lineTo(x2, y2);
      ctx.stroke();
      break;
    }
    case 'text': {
      const size = op.size * s;
      ctx.font = `600 ${size}px Inter, system-ui, sans-serif`;
      ctx.textBaseline = 'top';
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(2, op.size / 7) * s;
      ctx.strokeStyle = haloFor(op.color);
      ctx.strokeText(op.text, X(op.x), Y(op.y));
      ctx.fillStyle = op.color;
      ctx.fillText(op.text, X(op.x), Y(op.y));
      break;
    }
    case 'blur': {
      const area = intersect({ x: X(op.x), y: Y(op.y), w: op.w * s, h: op.h * s }, { x: 0, y: 0, w: canvas.width, h: canvas.height });
      if (!area) break;
      const r = Math.max(1, op.radius * s);
      const pad = Math.ceil(r * 3);
      const sx = Math.max(0, Math.floor(area.x - pad));
      const sy = Math.max(0, Math.floor(area.y - pad));
      const sw = Math.min(canvas.width, Math.ceil(area.x + area.w + pad)) - sx;
      const sh = Math.min(canvas.height, Math.ceil(area.y + area.h + pad)) - sy;
      const tmp = new OffscreenCanvas(sw, sh);
      tmp.getContext('2d')!.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
      // duas passadas de desfoque: forte o bastante para texto não ser lido
      const tmp2 = new OffscreenCanvas(sw, sh);
      const t2 = tmp2.getContext('2d')!;
      t2.filter = `blur(${r}px)`;
      t2.drawImage(tmp, 0, 0);
      ctx.beginPath();
      ctx.rect(area.x, area.y, area.w, area.h);
      ctx.clip();
      ctx.filter = `blur(${r}px)`;
      ctx.drawImage(tmp2, sx, sy);
      for (const c of [tmp, tmp2]) {
        c.width = 1;
        c.height = 1;
      }
      break;
    }
    case 'pixelate': {
      const b = Math.max(2, op.block * s);
      const area = intersect({ x: X(op.x), y: Y(op.y), w: op.w * s, h: op.h * s }, { x: 0, y: 0, w: canvas.width, h: canvas.height });
      if (!area) break;
      // grade presa ao canto da área (igual em qualquer pedaço da imagem)
      const gx = X(op.x);
      const gy = Y(op.y);
      const c0 = Math.floor((area.x - gx) / b);
      const r0 = Math.floor((area.y - gy) / b);
      const c1 = Math.ceil((area.x + area.w - gx) / b);
      const r1 = Math.ceil((area.y + area.h - gy) / b);
      const cols = Math.max(1, c1 - c0);
      const rows = Math.max(1, r1 - r0);
      const small = new OffscreenCanvas(cols, rows);
      const sctx = small.getContext('2d')!;
      sctx.imageSmoothingEnabled = true;
      sctx.imageSmoothingQuality = 'high';
      sctx.drawImage(canvas, gx + c0 * b, gy + r0 * b, cols * b, rows * b, 0, 0, cols, rows);
      ctx.beginPath();
      ctx.rect(area.x, area.y, area.w, area.h);
      ctx.clip();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(small, 0, 0, cols, rows, gx + c0 * b, gy + r0 * b, cols * b, rows * b);
      break;
    }
    default:
      break;
  }
  ctx.restore();
}

/** Desenha as partes da imagem que tocam a região. */
export async function drawBase(canvas: OffscreenCanvas, parts: PartSource[], cache: BitmapCache, region: Rect, s: number): Promise<void> {
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = s < 1 ? 'medium' : 'high';
  for (const p of parts) {
    const inter = intersect(region, { x: 0, y: p.top, w: p.w, h: p.h });
    if (!inter) continue;
    const bmp = await cache.get(p.index);
    ctx.drawImage(bmp, inter.x, inter.y - p.top, inter.w, inter.h, (inter.x - region.x) * s, (inter.y - region.y) * s, inter.w * s, inter.h * s);
  }
}

/**
 * Região da imagem (coordenadas originais) com as operações aplicadas, na escala s.
 * Desenha com margem (desfoque e pixelização leem pixels vizinhos) e devolve só a região.
 */
export async function renderRegion(parts: PartSource[], cache: BitmapCache, ops: Op[], region: Rect, s: number, size: { W: number; H: number }): Promise<OffscreenCanvas> {
  const m = effectMargin(ops);
  const outer = intersect({ x: region.x - m, y: region.y - m, w: region.w + 2 * m, h: region.h + 2 * m }, { x: 0, y: 0, w: size.W, h: size.H }) || region;
  const cw = Math.max(1, Math.round(outer.w * s));
  const ch = Math.max(1, Math.round(outer.h * s));
  const work = new OffscreenCanvas(cw, ch);
  await drawBase(work, parts, cache, outer, s);
  for (const op of ops) if (op.type !== 'crop') applyOp(work, op, outer.x, outer.y, s);
  if (outer.x === region.x && outer.y === region.y && outer.w === region.w && outer.h === region.h) return work;
  const out = new OffscreenCanvas(Math.max(1, Math.round(region.w * s)), Math.max(1, Math.round(region.h * s)));
  out.getContext('2d')!.drawImage(work, Math.round((region.x - outer.x) * s), Math.round((region.y - outer.y) * s), out.width, out.height, 0, 0, out.width, out.height);
  work.width = 1;
  work.height = 1;
  return out;
}
