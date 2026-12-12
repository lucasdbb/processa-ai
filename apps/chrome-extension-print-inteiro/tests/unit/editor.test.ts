import { describe, expect, it } from 'vitest';
import { cropOf, effectMargin, haloFor, History, intersect, makeCrop, normRect, opBounds, type Op } from '../../src/editor/model';

describe('modelo do editor', () => {
  it('retângulo a partir de dois pontos em qualquer direção', () => {
    expect(normRect(50, 80, 10, 20)).toEqual({ x: 10, y: 20, w: 40, h: 60 });
    expect(intersect({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 })).toEqual({ x: 5, y: 5, w: 5, h: 5 });
    expect(intersect({ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: 20, w: 1, h: 1 })).toBeNull();
  });

  it('desfazer e refazer; uma operação nova apaga o que dava para refazer', () => {
    const hist = new History();
    const a: Op = { type: 'rect', x: 1, y: 1, w: 5, h: 5, color: '#f00', width: 2 };
    const b: Op = { type: 'line', x1: 0, y1: 0, x2: 9, y2: 9, color: '#000', width: 2 };
    hist.push(a);
    hist.push(b);
    expect(hist.undo()).toBe(true);
    expect(hist.ops).toEqual([a]);
    expect(hist.canRedo).toBe(true);
    expect(hist.redo()).toBe(true);
    expect(hist.ops).toEqual([a, b]);
    hist.undo();
    hist.push({ type: 'text', x: 0, y: 0, text: 'oi', color: '#fff', size: 20 });
    expect(hist.canRedo).toBe(false);
    expect(hist.undo() && hist.undo() && !hist.undo()).toBe(true);
  });

  it('corte dentro do corte, sempre em coordenadas da imagem original', () => {
    const W = 1000;
    const H = 5000;
    const ops: Op[] = [];
    expect(cropOf(ops, W, H)).toEqual({ x: 0, y: 0, w: W, h: H });
    const c1 = makeCrop(ops, { x: 100, y: 200, w: 500, h: 1000 }, W, H)!;
    ops.push(c1);
    expect(cropOf(ops, W, H)).toEqual({ x: 100, y: 200, w: 500, h: 1000 });
    // o segundo corte passa da borda do primeiro: fica dentro dele
    const c2 = makeCrop(ops, { x: 50, y: 1000, w: 300, h: 900 }, W, H)!;
    expect(c2).toEqual({ type: 'crop', x: 100, y: 1000, w: 250, h: 200 });
    ops.push(c2);
    // desfazer o segundo corte volta ao primeiro
    ops.pop();
    expect(cropOf(ops, W, H)).toEqual({ x: 100, y: 200, w: 500, h: 1000 });
    // pequeno demais ou fora: recusado
    expect(makeCrop(ops, { x: 101, y: 201, w: 2, h: 2 }, W, H)).toBeNull();
    expect(makeCrop(ops, { x: 900, y: 4000, w: 50, h: 50 }, W, H)).toBeNull();
  });

  it('margem de leitura para desfoque e pixelização (limitada)', () => {
    expect(effectMargin([])).toBe(0);
    expect(effectMargin([{ type: 'blur', x: 0, y: 0, w: 1, h: 1, radius: 8 }, { type: 'pixelate', x: 0, y: 0, w: 1, h: 1, block: 12 }])).toBe(36);
    expect(effectMargin(Array.from({ length: 50 }, () => ({ type: 'blur', x: 0, y: 0, w: 1, h: 1, radius: 20 }) as Op))).toBe(600);
  });

  it('caixa das operações inclui o traço', () => {
    expect(opBounds({ type: 'rect', x: 10, y: 10, w: 20, h: 20, color: '#000', width: 4 })).toEqual({ x: 6, y: 6, w: 28, h: 28 });
    const arrow = opBounds({ type: 'arrow', x1: 0, y1: 0, x2: 100, y2: 0, color: '#000', width: 2 });
    expect(arrow.x).toBeLessThan(0);
    expect(arrow.w).toBeGreaterThan(100);
  });

  it('contorno do texto contrasta com a cor do texto', () => {
    expect(haloFor('#FFFFFF')).toContain('0,0,0');
    expect(haloFor('#111827')).toContain('255,255,255');
    expect(haloFor('#F59E0B')).toContain('0,0,0');
  });
});
