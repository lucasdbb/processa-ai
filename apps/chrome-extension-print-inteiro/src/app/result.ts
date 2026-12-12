// Resultado da captura avulsa (clique no ícone): prévia, avisos, downloads, editor e o
// botão para capturar as subpáginas do site.

import type { CaptureItem } from '../shared/types';
import { getBatch, getItems, getPart } from '../shared/db';
import { formatDateTime, formatNumber, t } from '../shared/i18n';
import { downloadBlob, exportPdf, exportSingle, failText } from '../export/exporter';
import { h, icon, announce } from './dom';

/** Avisos da captura, em texto para a pessoa. */
export function noteTexts(it: CaptureItem): string[] {
  const out: string[] = [];
  for (const n of it.notes || []) {
    if (n === 'so-visivel') out.push(t('noteVisibleOnly'));
    else if (n === 'pdf-so-visivel') out.push(t('notePdfVisible'));
    else if (n === 'cortada-altura') out.push(t('noteTruncatedHeight'));
    else if (n === 'cortada-largura') out.push(t('noteTruncatedWidth'));
    else if (n === 'area-interna') out.push(t('noteInnerScroll'));
    else if (n === 'cookie-nao-encontrado') out.push(t('noteCookieNotFound'));
    else if (n.startsWith('cookie:')) out.push(t('noteCookieClicked', [n.slice(7)]));
    else if (n.startsWith('redirecionou:')) out.push(t('noteRedirected', [n.slice(13)]));
  }
  return out;
}

export function sizeText(it: CaptureItem): string {
  const w = it.parts[0]?.w || 0;
  const hgt = it.height || it.parts.reduce((s, p) => s + p.h, 0);
  const base = t('sizePx', [formatNumber(w), formatNumber(hgt)]);
  return it.parts.length > 1 ? `${base} · ${t('partsCount', [it.parts.length])}` : base;
}

/** Botão que roda uma tarefa longa, com estado de "preparando" e aviso de erro. */
export function busyButton(label: string, cls: string, task: () => Promise<void>, errorBox: HTMLElement): HTMLButtonElement {
  const b = h('button', { type: 'button', class: cls }, label);
  b.addEventListener('click', async () => {
    if (b.disabled) return;
    b.disabled = true;
    b.setAttribute('aria-busy', 'true');
    const old = b.textContent || label;
    b.textContent = t('preparing');
    errorBox.hidden = true;
    try {
      await task();
    } catch (e) {
      errorBox.hidden = false;
      errorBox.textContent = `${t('exportError')} ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      b.textContent = old;
      b.disabled = false;
      b.removeAttribute('aria-busy');
    }
  });
  return b;
}

export async function showResult(view: HTMLElement, batchId: string) {
  const batch = await getBatch(batchId);
  if (!batch) throw new Error(t('notFound'));
  if (batch.kind === 'site') {
    location.replace(`#/lote/${batchId}`);
    return;
  }
  const [it] = await getItems(batchId);
  if (!it) throw new Error(t('notFound'));
  const urls: string[] = [];
  let host = '';
  try {
    host = new URL(it.url).host;
  } catch {
    host = it.url;
  }
  document.title = `${it.title || host} · ${t('extShortName')}`;
  const page = h('section', { class: 'page' });
  view.append(page);
  page.append(
    h('p', { class: 'overline' }, h('span', { class: 'glow-dot', 'aria-hidden': 'true' }), t('resultOverline')),
    h('h1', { class: 'page-title' }, it.title || host || t('untitled')),
    h('p', { class: 'url' }, it.url),
  );

  if (it.status !== 'ok') {
    page.append(
      h(
        'div',
        { class: 'card card-error', role: 'alert' },
        h('p', null, icon('warn'), ' ', t('resultFailed'), ' ', h('strong', null, failText(it))),
        it.detail ? h('p', { class: 'muted small' }, it.detail) : null,
        h('p', null, it.reason === 'no-access' ? t('resultNoAccessHint') : t('resultRetryHint')),
      ),
      h('p', null, h('a', { href: '#/', class: 'btn btn-secondary' }, t('backHome'))),
    );
    return;
  }

  page.append(h('p', { class: 'meta' }, [it.capturedAt ? t('capturedAt', [formatDateTime(it.capturedAt)]) : '', sizeText(it)].filter(Boolean).join(' · ')));
  const notes = noteTexts(it);
  if (notes.length) page.append(h('ul', { class: 'card card-note notes' }, notes.map((n) => h('li', null, n))));
  page.append(h('p', { class: 'card card-note', role: 'note' }, icon('warn'), ' ', t('privacyWarning')));

  const errorBox = h('p', { class: 'card card-error', role: 'alert', hidden: true });
  const settings = batch.settings;
  const canSite = /^https?:/.test(batch.startUrl);
  page.append(
    h(
      'div',
      { class: 'actions' },
      busyButton(t('downloadPng'), 'btn btn-primary', async () => {
        downloadBlob(await exportSingle({ batch, items: [it], item: it, format: 'png', jpegQuality: settings.jpegQuality }));
        announce(t('downloadStarted'));
      }, errorBox),
      busyButton(t('downloadJpeg'), 'btn btn-secondary', async () => {
        downloadBlob(await exportSingle({ batch, items: [it], item: it, format: 'jpeg', jpegQuality: settings.jpegQuality }));
        announce(t('downloadStarted'));
      }, errorBox),
      busyButton(t('downloadPdf'), 'btn btn-secondary', async () => {
        downloadBlob(await exportPdf({ batch, items: [it], jpegQuality: settings.jpegQuality }));
        announce(t('downloadStarted'));
      }, errorBox),
      h('a', { href: `#/editor/${batchId}/${it.id}`, class: 'btn btn-secondary' }, t('edit')),
    ),
    errorBox,
  );
  if (canSite) {
    page.append(
      h(
        'div',
        { class: 'card card-cta' },
        h('div', null, h('h2', null, t('siteCtaTitle')), h('p', { class: 'muted' }, t('siteCtaText', [host]))),
        h('a', { href: `#/descobrir/${batchId}`, class: 'btn btn-primary' }, t('captureSubpages')),
      ),
    );
  }

  const preview = h('div', { class: 'preview', role: 'group', 'aria-label': t('previewLabel') });
  page.append(h('h2', { class: 'visually-hidden' }, t('previewLabel')), preview);
  for (let i = 0; i < it.parts.length; i++) {
    const p = await getPart(it.id, it.rev, i);
    if (!p) continue;
    const u = URL.createObjectURL(p.blob);
    urls.push(u);
    preview.append(
      h('img', {
        src: u,
        class: 'preview-img',
        loading: 'lazy',
        width: p.w,
        height: p.h,
        alt: it.parts.length > 1 ? t('previewAltPart', [it.title || host, i + 1, it.parts.length]) : t('previewAlt', [it.title || host]),
      }),
    );
  }
  return () => {
    for (const u of urls.splice(0)) URL.revokeObjectURL(u);
  };
}
