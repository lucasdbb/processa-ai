// Editor da captura: cortar, desfocar, pixelar, seta, retângulo, elipse, linha e texto,
// com cor, espessura, desfazer e refazer. A tela desenha só a região visível (imagens de
// 40 mil px de altura não travam); salvar desenha a imagem inteira em faixas e guarda
// uma revisão nova no lote (a captura original continua guardada e pode voltar).
//
// Teclado: Tab chega na imagem; as setas movem o cursor (Shift = passo maior); Enter
// marca o primeiro e o segundo ponto (ou abre o campo de texto); Esc cancela.
// Atalhos das ferramentas: C, B, P, A, R, E, L, T. Ctrl+Z desfaz; Ctrl+Shift+Z ou Ctrl+Y refaz.

import type { CaptureItem } from '../shared/types';
import { deleteParts, getBatch, getItem, getPart, partRevisions, putItem, putPart, putThumb } from '../shared/db';
import { formatNumber, t } from '../shared/i18n';
import { partHeights } from '../capture/stitch';
import { thumbFrom } from '../capture/engine';
import { BlobCollector, ZipStream } from '../export/zip';
import { singleName } from '../export/names';
import { downloadBlob } from '../export/exporter';
import { announce, h } from '../app/dom';
import { BitmapCache, renderRegion, type PartSource } from './render';
import { cropOf, History, makeCrop, MIN_SIZE, normRect, type Op, type Tool } from './model';

const COLORS = ['#EF4444', '#F59E0B', '#22C55E', '#06B6D4', '#6366F1', '#111827', '#FFFFFF'];
const TOOL_KEYS: Record<string, Tool> = { c: 'crop', b: 'blur', p: 'pixelate', a: 'arrow', r: 'rect', e: 'ellipse', l: 'line', t: 'text' };
const TOOLS: Tool[] = ['crop', 'blur', 'pixelate', 'arrow', 'rect', 'ellipse', 'line', 'text'];

export async function showEditor(view: HTMLElement, batchId: string, itemId: string) {
  const batch = await getBatch(batchId);
  const loaded = await getItem(itemId);
  if (!batch || !loaded || loaded.status !== 'ok' || !loaded.parts.length) throw new Error(t('notFound'));
  const it: CaptureItem = loaded;
  const back = batch.kind === 'single' ? `#/captura/${batchId}` : `#/lote/${batchId}`;
  const scale = it.scale || 1;
  const W = it.parts[0].w;
  let H = 0;
  const parts: PartSource[] = it.parts.map((p, index) => {
    const s = { index, top: H, w: p.w, h: p.h };
    H += p.h;
    return s;
  });
  const cache = new BitmapCache(async (i) => {
    const p = await getPart(it.id, it.rev, i);
    if (!p) throw new Error('parte-faltando');
    return p.blob;
  });
  const hist = new History();
  let tool: Tool = 'rect';
  let color = COLORS[0];
  let thickness: 1 | 2 | 3 = 2;
  let zoomMode: 'fit' | number = 'fit';
  let zoom = 1;
  let alive = true;
  let busy = false;
  const title = it.title || it.url;
  document.title = `${t('editorTitle')} · ${title}`;

  const strokeW = () => [0, 2, 4, 8][thickness] * scale;
  const textSize = () => [0, 16, 24, 36][thickness] * scale;

  // ------------------------------------------------------------ barra de ferramentas
  const toolBtns = new Map<Tool, HTMLButtonElement>();
  const toolGroup = h('div', { class: 'tool-group', role: 'group', 'aria-label': t('toolsLabel') });
  for (const tl of TOOLS) {
    const key = Object.entries(TOOL_KEYS).find(([, v]) => v === tl)![0].toUpperCase();
    const b = h('button', { type: 'button', class: 'tool-btn', 'aria-pressed': String(tl === tool), title: `${t(`tool_${tl}`)} (${key})` }, t(`tool_${tl}`));
    b.addEventListener('click', () => setTool(tl));
    toolBtns.set(tl, b);
    toolGroup.append(b);
  }
  const swatches = h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': t('colorLabel') });
  const swatchBtns: HTMLButtonElement[] = [];
  for (const c of COLORS) {
    const b = h('button', { type: 'button', class: 'swatch', role: 'radio', 'aria-checked': String(c === color), 'aria-label': t(`color_${c.slice(1).toLowerCase()}`), style: `--swatch:${c}` });
    b.addEventListener('click', () => setColor(c));
    swatchBtns.push(b);
    swatches.append(b);
  }
  const custom = h('input', { type: 'color', value: color, 'aria-label': t('colorCustom'), class: 'color-input' });
  custom.addEventListener('input', () => setColor(custom.value));
  const thick = h('select', { 'aria-label': t('thicknessLabel') }, h('option', { value: '1' }, t('thin')), h('option', { value: '2', selected: true }, t('medium')), h('option', { value: '3' }, t('thick')));
  thick.addEventListener('change', () => (thickness = Number(thick.value) as 1 | 2 | 3));
  const undoBtn = h('button', { type: 'button', class: 'btn btn-ghost btn-small', title: 'Ctrl+Z' }, t('undo'));
  const redoBtn = h('button', { type: 'button', class: 'btn btn-ghost btn-small', title: 'Ctrl+Shift+Z' }, t('redo'));
  const zoomSel = h(
    'select',
    { 'aria-label': t('zoomLabel') },
    h('option', { value: 'fit', selected: true }, t('zoomFit')),
    h('option', { value: '0.5' }, '50%'),
    h('option', { value: '1' }, '100%'),
    h('option', { value: '2' }, '200%'),
  );
  const restoreBtn = h('button', { type: 'button', class: 'btn btn-ghost btn-small', hidden: it.rev === 0 }, t('restoreOriginal'));
  const downloadBtn = h('button', { type: 'button', class: 'btn btn-secondary btn-small' }, t('downloadEdited'));
  const saveBtn = h('button', { type: 'button', class: 'btn btn-primary btn-small' }, t('saveToBatch'));
  const closeBtn = h('button', { type: 'button', class: 'btn btn-ghost btn-small' }, t('close'));
  const status = h('p', { class: 'editor-status', role: 'status' });

  // ------------------------------------------------------------ área da imagem
  const canvas = h('canvas', { class: 'editor-canvas', 'aria-hidden': 'true' });
  const overlay = h('canvas', { class: 'editor-overlay', 'aria-hidden': 'true' });
  const layer = h('div', { class: 'editor-layer' }, canvas, overlay);
  const spacer = h('div', { class: 'editor-spacer' }, layer);
  const stage = h('div', { class: 'editor-stage', tabindex: '0', role: 'application', 'aria-label': t('stageLabel', [title]), 'aria-describedby': 'editor-help' }, spacer);
  const textInput = h('input', { type: 'text', class: 'editor-text', hidden: true, 'aria-label': t('textInputLabel') });
  const wrap = h('div', { class: 'editor-wrap' }, stage, textInput);

  view.append(
    h(
      'section',
      { class: 'editor' },
      h('h1', { class: 'visually-hidden' }, `${t('editorTitle')}: ${title}`),
      h(
        'div',
        { class: 'editor-toolbar', role: 'toolbar', 'aria-label': t('editorToolbar') },
        toolGroup,
        h('div', { class: 'tool-group' }, swatches, custom, thick),
        h('div', { class: 'tool-group' }, undoBtn, redoBtn, zoomSel),
        h('div', { class: 'tool-group tool-end' }, restoreBtn, downloadBtn, saveBtn, closeBtn),
      ),
      wrap,
      h('p', { class: 'editor-help', id: 'editor-help' }, t('editorHelp')),
      status,
    ),
  );

  function setTool(tl: Tool) {
    tool = tl;
    for (const [k, b] of toolBtns) b.setAttribute('aria-pressed', String(k === tl));
    start = null;
    drawOverlay();
    announce(t('toolSelected', [t(`tool_${tl}`)]));
  }
  function setColor(c: string) {
    color = c;
    for (const b of swatchBtns) b.setAttribute('aria-checked', String(b.style.getPropertyValue('--swatch').trim().toLowerCase() === c.toLowerCase()));
    custom.value = /^#[0-9a-f]{6}$/i.test(c) ? c : custom.value;
  }

  // ------------------------------------------------------------ desenho
  let drawToken = 0;
  let viewW = 0;
  let viewH = 0;

  function layout() {
    const crop = cropOf(hist.ops, W, H);
    const avail = Math.max(100, stage.clientWidth - 2);
    zoom = zoomMode === 'fit' ? Math.min(1 / scale, avail / crop.w) : (zoomMode as number) / scale;
    spacer.style.width = `${Math.max(1, Math.round(crop.w * zoom))}px`;
    spacer.style.height = `${Math.max(1, Math.round(crop.h * zoom))}px`;
    viewW = Math.min(stage.clientWidth, Math.round(crop.w * zoom));
    viewH = Math.min(stage.clientHeight, Math.round(crop.h * zoom));
    const dpr = window.devicePixelRatio || 1;
    for (const c of [canvas, overlay]) {
      c.style.width = `${viewW}px`;
      c.style.height = `${viewH}px`;
      c.width = Math.max(1, Math.round(viewW * dpr));
      c.height = Math.max(1, Math.round(viewH * dpr));
    }
    layer.style.width = `${viewW}px`;
    layer.style.height = `${viewH}px`;
    undoBtn.disabled = !hist.canUndo || busy;
    redoBtn.disabled = !hist.canRedo || busy;
  }

  /** Região visível, em coordenadas da imagem original. */
  function visibleRegion() {
    const crop = cropOf(hist.ops, W, H);
    const x = crop.x + stage.scrollLeft / zoom;
    const y = crop.y + stage.scrollTop / zoom;
    return { x, y, w: Math.min(viewW / zoom, crop.x + crop.w - x), h: Math.min(viewH / zoom, crop.y + crop.h - y) };
  }

  let scheduled = false;
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      void draw();
    });
  }

  async function draw() {
    if (!alive) return;
    const token = ++drawToken;
    const region = visibleRegion();
    if (region.w <= 0 || region.h <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    try {
      const img = await renderRegion(parts, cache, hist.ops, region, zoom * dpr, { W, H });
      if (token !== drawToken || !alive) return;
      const ctx = canvas.getContext('2d')!;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      img.width = 1;
      img.height = 1;
      drawOverlay();
    } catch (e) {
      status.textContent = `${t('editorError')} ${e instanceof Error ? e.message : String(e)}`;
    }
  }

  // ------------------------------------------------------------ ponteiro e teclado
  let start: { x: number; y: number } | null = null;
  let current: { x: number; y: number } | null = null;
  let cursor: { x: number; y: number } | null = null;
  /** O cursor de teclado só aparece depois que a pessoa usa as setas (quem usa o mouse não vê). */
  let keyboardMode = false;

  function toImage(clientX: number, clientY: number) {
    const r = overlay.getBoundingClientRect();
    const crop = cropOf(hist.ops, W, H);
    return {
      x: Math.min(crop.x + crop.w, Math.max(crop.x, crop.x + (stage.scrollLeft + (clientX - r.left)) / zoom)),
      y: Math.min(crop.y + crop.h, Math.max(crop.y, crop.y + (stage.scrollTop + (clientY - r.top)) / zoom)),
    };
  }

  function toView(p: { x: number; y: number }) {
    const crop = cropOf(hist.ops, W, H);
    const dpr = window.devicePixelRatio || 1;
    return { x: ((p.x - crop.x) * zoom - stage.scrollLeft) * dpr, y: ((p.y - crop.y) * zoom - stage.scrollTop) * dpr };
  }

  function drawOverlay() {
    const ctx = overlay.getContext('2d')!;
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    const dpr = window.devicePixelRatio || 1;
    if (start && current) {
      const a = toView(start);
      const b = toView(current);
      ctx.save();
      ctx.setLineDash([6 * dpr, 4 * dpr]);
      ctx.lineWidth = 1.5 * dpr;
      ctx.strokeStyle = tool === 'crop' || tool === 'blur' || tool === 'pixelate' ? '#00F0FF' : color;
      if (tool === 'line' || tool === 'arrow') {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      } else if (tool === 'ellipse') {
        ctx.beginPath();
        ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2 || 0.5, Math.abs(b.y - a.y) / 2 || 0.5, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      }
      ctx.restore();
    }
    const c = cursor && keyboardMode && document.activeElement === stage ? toView(cursor) : null;
    if (c) {
      ctx.save();
      ctx.strokeStyle = '#00F0FF';
      ctx.lineWidth = 2 * dpr;
      ctx.beginPath();
      ctx.moveTo(c.x - 10 * dpr, c.y);
      ctx.lineTo(c.x + 10 * dpr, c.y);
      ctx.moveTo(c.x, c.y - 10 * dpr);
      ctx.lineTo(c.x, c.y + 10 * dpr);
      ctx.stroke();
      ctx.restore();
    }
  }

  function commit(a: { x: number; y: number }, b: { x: number; y: number }) {
    const r = normRect(a.x, a.y, b.x, b.y);
    const minSide = Math.max(MIN_SIZE, 3 / zoom);
    let op: Op | null = null;
    if (tool === 'crop') {
      op = makeCrop(hist.ops, r, W, H);
      if (!op) status.textContent = t('cropTooSmall');
    } else if (tool === 'rect' || tool === 'ellipse') {
      if (r.w >= minSide && r.h >= minSide) op = { type: tool, ...r, color, width: strokeW() };
    } else if (tool === 'blur') {
      if (r.w >= minSide && r.h >= minSide) op = { type: 'blur', ...r, radius: 8 * scale };
    } else if (tool === 'pixelate') {
      if (r.w >= minSide && r.h >= minSide) op = { type: 'pixelate', ...r, block: Math.max(4, Math.round(12 * scale)) };
    } else if (tool === 'line' || tool === 'arrow') {
      if (Math.hypot(b.x - a.x, b.y - a.y) >= minSide) op = { type: tool, x1: a.x, y1: a.y, x2: b.x, y2: b.y, color, width: strokeW() };
    }
    if (!op) return;
    hist.push(op);
    afterChange(op.type === 'crop');
    announce(t('opAdded', [t(`tool_${tool}`)]));
  }

  function afterChange(relayout: boolean) {
    if (relayout) {
      layout();
      stage.scrollTop = 0;
      stage.scrollLeft = 0;
    }
    undoBtn.disabled = !hist.canUndo || busy;
    redoBtn.disabled = !hist.canRedo || busy;
    schedule();
  }

  function openText(p: { x: number; y: number }) {
    const v = toView(p);
    const dpr = window.devicePixelRatio || 1;
    const r = overlay.getBoundingClientRect();
    const wr = wrap.getBoundingClientRect();
    textInput.hidden = false;
    textInput.value = '';
    textInput.style.left = `${r.left - wr.left + v.x / dpr}px`;
    textInput.style.top = `${r.top - wr.top + v.y / dpr}px`;
    textInput.style.fontSize = `${Math.max(12, textSize() * zoom)}px`;
    textInput.style.color = color;
    textInput.dataset.x = String(p.x);
    textInput.dataset.y = String(p.y);
    textInput.focus();
  }

  function closeText(save: boolean) {
    if (textInput.hidden) return;
    const text = textInput.value.trim();
    textInput.hidden = true;
    if (save && text) {
      hist.push({ type: 'text', x: Number(textInput.dataset.x), y: Number(textInput.dataset.y), text: text.slice(0, 300), color, size: textSize() });
      afterChange(false);
      announce(t('opAdded', [t('tool_text')]));
    }
    stage.focus();
  }

  textInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      closeText(true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeText(false);
    }
  });
  textInput.addEventListener('blur', () => closeText(true));

  overlay.addEventListener('pointerdown', (e) => {
    if (busy || e.button !== 0) return;
    keyboardMode = false;
    const p = toImage(e.clientX, e.clientY);
    if (tool === 'text') {
      e.preventDefault();
      openText(p);
      return;
    }
    overlay.setPointerCapture(e.pointerId);
    start = p;
    current = p;
    drawOverlay();
  });
  overlay.addEventListener('pointermove', (e) => {
    if (!start) return;
    current = toImage(e.clientX, e.clientY);
    drawOverlay();
  });
  overlay.addEventListener('pointerup', (e) => {
    if (!start) return;
    const a = start;
    const b = toImage(e.clientX, e.clientY);
    start = null;
    current = null;
    drawOverlay();
    commit(a, b);
  });
  overlay.addEventListener('pointercancel', () => {
    start = null;
    current = null;
    drawOverlay();
  });

  function ensureCursor() {
    if (!cursor) {
      const r = visibleRegion();
      cursor = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
    }
  }

  function keepCursorVisible() {
    if (!cursor) return;
    const crop = cropOf(hist.ops, W, H);
    const vx = (cursor.x - crop.x) * zoom;
    const vy = (cursor.y - crop.y) * zoom;
    if (vy < stage.scrollTop + 20) stage.scrollTop = Math.max(0, vy - 40);
    else if (vy > stage.scrollTop + stage.clientHeight - 20) stage.scrollTop = vy - stage.clientHeight + 40;
    if (vx < stage.scrollLeft + 20) stage.scrollLeft = Math.max(0, vx - 40);
    else if (vx > stage.scrollLeft + stage.clientWidth - 20) stage.scrollLeft = vx - stage.clientWidth + 40;
  }

  function onKey(e: KeyboardEvent) {
    if (!alive || busy) return;
    const target = e.target as HTMLElement;
    if (target === textInput || target instanceof HTMLSelectElement || (target instanceof HTMLInputElement && target.type !== 'button')) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey ? hist.redo() : hist.undo()) afterChange(true);
      return;
    }
    if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      if (hist.redo()) afterChange(true);
      return;
    }
    if (mod || e.altKey) return;
    const tl = TOOL_KEYS[e.key.toLowerCase()];
    if (tl) {
      e.preventDefault();
      setTool(tl);
      return;
    }
    if (target !== stage) return;
    const crop = cropOf(hist.ops, W, H);
    const step = (e.shiftKey ? 50 : 10) / zoom;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[e.key]) {
      e.preventDefault();
      keyboardMode = true;
      ensureCursor();
      cursor = {
        x: Math.min(crop.x + crop.w, Math.max(crop.x, cursor!.x + moves[e.key][0])),
        y: Math.min(crop.y + crop.h, Math.max(crop.y, cursor!.y + moves[e.key][1])),
      };
      if (start) current = cursor;
      keepCursorVisible();
      drawOverlay();
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      keyboardMode = true;
      ensureCursor();
      if (tool === 'text') {
        openText(cursor!);
        return;
      }
      if (!start) {
        start = cursor;
        current = cursor;
        announce(t('firstPointSet'));
      } else {
        const a = start;
        start = null;
        current = null;
        commit(a, cursor!);
      }
      drawOverlay();
      return;
    }
    if (e.key === 'Escape' && start) {
      e.preventDefault();
      start = null;
      current = null;
      drawOverlay();
    }
  }
  document.addEventListener('keydown', onKey);
  stage.addEventListener('focus', () => {
    ensureCursor();
    drawOverlay();
  });
  stage.addEventListener('blur', () => drawOverlay());
  stage.addEventListener('scroll', () => {
    closeText(true);
    schedule();
  });
  const ro = new ResizeObserver(() => {
    layout();
    schedule();
  });
  ro.observe(stage);

  undoBtn.addEventListener('click', () => {
    if (hist.undo()) afterChange(true);
  });
  redoBtn.addEventListener('click', () => {
    if (hist.redo()) afterChange(true);
  });
  zoomSel.addEventListener('change', () => {
    zoomMode = zoomSel.value === 'fit' ? 'fit' : Number(zoomSel.value);
    layout();
    schedule();
  });

  // ------------------------------------------------------------ salvar, baixar, restaurar
  function setBusy(b: boolean) {
    busy = b;
    for (const el of [saveBtn, downloadBtn, restoreBtn, closeBtn, undoBtn, redoBtn]) el.disabled = b;
    if (!b) {
      undoBtn.disabled = !hist.canUndo;
      redoBtn.disabled = !hist.canRedo;
    }
  }

  /** Imagem editada inteira, em faixas (partes de até 16.384 px), uma por vez. */
  async function renderStrips(each: (canvas: OffscreenCanvas, index: number, count: number) => Promise<void>) {
    const crop = cropOf(hist.ops, W, H);
    const heights = partHeights(crop.w, crop.h);
    let top = 0;
    for (let i = 0; i < heights.length; i++) {
      status.textContent = t('renderingPart', [i + 1, heights.length]);
      const c = await renderRegion(parts, cache, hist.ops, { x: crop.x, y: crop.y + top, w: crop.w, h: heights[i] }, 1, { W, H });
      await each(c, i, heights.length);
      c.width = 1;
      c.height = 1;
      top += heights[i];
    }
    return { crop, heights };
  }

  saveBtn.addEventListener('click', async () => {
    if (busy) return;
    if (!hist.ops.length) {
      location.hash = back;
      return;
    }
    setBusy(true);
    try {
      const revs = await partRevisions(it.id);
      const rev = Math.max(0, ...revs) + 1;
      const { crop, heights } = await renderStrips(async (c, i) => {
        if (i === 0) await putThumb(it.id, await thumbFrom(c));
        const blob = await c.convertToBlob({ type: 'image/png' });
        await putPart({ itemId: it.id, rev, index: i, blob, w: c.width, h: c.height });
      });
      for (const r of await partRevisions(it.id)) if (r !== 0 && r !== rev) await deleteParts(it.id, r);
      it.rev = rev;
      it.parts = heights.map((hh) => ({ w: crop.w, h: hh }));
      it.height = crop.h;
      it.cssWidth = Math.round(crop.w / scale);
      it.notes = [...(it.notes || []).filter((n) => n !== 'editada'), 'editada'];
      await putItem(it);
      hist.clear();
      announce(t('savedEdit'));
      location.hash = back;
    } catch (e) {
      status.textContent = `${t('editorError')} ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      setBusy(false);
    }
  });

  downloadBtn.addEventListener('click', async () => {
    if (busy) return;
    setBusy(true);
    try {
      const blobs: Blob[] = [];
      await renderStrips(async (c) => {
        blobs.push(await c.convertToBlob({ type: 'image/png' }));
      });
      const now = new Date();
      if (blobs.length === 1) downloadBlob({ name: singleName(it.url, now, 'png'), blob: blobs[0] });
      else {
        const col = new BlobCollector();
        const z = new ZipStream(col.push);
        const base = singleName(it.url, now, 'png').replace(/\.png$/, '');
        for (let i = 0; i < blobs.length; i++) z.add({ name: `${base}-${i + 1}.png`, data: new Uint8Array(await blobs[i].arrayBuffer()), compress: false, mtime: now });
        z.end();
        downloadBlob({ name: `${base}.zip`, blob: col.blob('application/zip') });
      }
      status.textContent = t('downloadStarted');
      announce(status.textContent);
    } catch (e) {
      status.textContent = `${t('editorError')} ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      setBusy(false);
    }
  });

  restoreBtn.addEventListener('click', async () => {
    if (busy || it.rev === 0) return;
    if (!confirm(t('confirmRestore'))) return;
    setBusy(true);
    try {
      const dims: Array<{ w: number; h: number }> = [];
      let first: Blob | null = null;
      for (let i = 0; ; i++) {
        const p = await getPart(it.id, 0, i);
        if (!p) break;
        if (i === 0) first = p.blob;
        dims.push({ w: p.w, h: p.h });
      }
      if (!dims.length || !first) throw new Error('original-faltando');
      for (const r of await partRevisions(it.id)) if (r !== 0) await deleteParts(it.id, r);
      const bmp = await createImageBitmap(first);
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      c.getContext('2d')!.drawImage(bmp, 0, 0);
      bmp.close();
      await putThumb(it.id, await thumbFrom(c));
      it.rev = 0;
      it.parts = dims;
      it.height = dims.reduce((s, d) => s + d.h, 0);
      it.cssWidth = Math.round(dims[0].w / scale);
      it.notes = (it.notes || []).filter((n) => n !== 'editada');
      await putItem(it);
      hist.clear();
      announce(t('restored'));
      location.hash = back;
    } catch (e) {
      status.textContent = `${t('editorError')} ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      setBusy(false);
    }
  });

  closeBtn.addEventListener('click', () => {
    if (hist.ops.length && !confirm(t('confirmDiscard'))) return;
    hist.clear();
    location.hash = back;
  });
  const beforeUnload = (e: BeforeUnloadEvent) => {
    if (hist.ops.length) {
      e.preventDefault();
      e.returnValue = '';
    }
  };
  window.addEventListener('beforeunload', beforeUnload);

  status.textContent = t('editorReady', [formatNumber(W), formatNumber(H)]);
  layout();
  schedule();
  stage.focus({ preventScroll: true });

  return () => {
    alive = false;
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('beforeunload', beforeUnload);
    ro.disconnect();
    cache.clear();
  };
}
