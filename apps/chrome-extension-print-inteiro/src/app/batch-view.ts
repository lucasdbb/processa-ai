// Tela do lote do modo site: andamento ao vivo (página atual, quantas faltam, tempo
// restante, pausar/continuar/cancelar), revisão em grade (abrir no editor, recapturar,
// remover) e exportação em ZIP e PDF.

import type { Batch, CaptureItem } from '../shared/types';
import { WIDTHS } from '../shared/types';
import { deleteItem, getBatch, getItems, getThumb, putBatch, putItems } from '../shared/db';
import { formatDateTime, formatDuration, formatNumber, t } from '../shared/i18n';
import { displayPath } from '../discovery/tree';
import { downloadBlob, exportPdf, exportZip, failText } from '../export/exporter';
import type { RunnerProgress } from '../capture/runner';
import { hasOrigins, hasSite } from './permissions';
import { announce, append, clear, h, icon } from './dom';
import { app } from './state';
import { startRun } from './runs';
import { busyButton, noteTexts } from './result';

function phaseText(p: RunnerProgress): string {
  const i = Math.min(p.total, p.index + 1);
  switch (p.phase) {
    case 'starting':
      return t('phaseStarting');
    case 'checking':
      return t('phaseChecking', [i, p.total]);
    case 'loading':
      return t('phaseLoading', [i, p.total]);
    case 'capturing':
      return p.blocks ? t('phaseCapturingBlocks', [i, p.total, p.blocks.done, p.blocks.total]) : t('phaseCapturing', [i, p.total]);
    case 'waiting':
      return t('phaseWaiting');
    case 'pausing':
      return t('phasePausing');
    case 'paused':
      return t('phasePaused');
    case 'hidden':
      return t('phaseHidden');
    case 'need-permission':
      return t('phaseNeedPermission');
    case 'finishing':
      return t('phaseFinishing');
    default:
      return '';
  }
}

export async function showBatch(view: HTMLElement, batchId: string) {
  let batch = await getBatch(batchId);
  if (!batch) throw new Error(t('notFound'));
  if (batch.kind === 'single') {
    location.replace(`#/captura/${batchId}`);
    return;
  }
  const startHost = new URL(batch.startUrl).host;
  document.title = `${t('batchTitle', [startHost])} · ${t('extShortName')}`;
  let items = await getItems(batchId);
  let alive = true;
  const thumbUrls = new Map<string, string>();
  const state = { sourceOk: false, hasAll: false };

  const page = h('section', { class: 'page page-wide' });
  view.append(page);
  const s = batch.settings;
  const settingsLine = [
    t(s.width === 'desktop' ? 'widthDesktop' : s.width === 'tablet' ? 'widthTablet' : 'widthMobile', [WIDTHS[s.width]]),
    s.format.toUpperCase(),
    t('waitShort', [formatNumber(s.extraWaitMs / 1000)]),
  ].join(' · ');
  append(page, [
    h('p', { class: 'overline' }, h('span', { class: 'glow-dot', 'aria-hidden': 'true' }), t('batchOverline')),
    h('h1', null, t('batchTitle', [startHost])),
    h('p', { class: 'meta' }, `${formatDateTime(batch.createdAt)} · ${settingsLine}`),
    batch.sourceBatchId ? h('p', null, h('a', { href: `#/descobrir/${batch.sourceBatchId}` }, t('backToSubpages'))) : null,
    h('p', { class: 'card card-note', role: 'note' }, icon('warn'), ' ', t('privacyWarning')),
  ]);

  // ------------------------------------------------------------ andamento
  const bar = h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-label': t('runProgressLabel') }, h('div', { class: 'progress-fill' }));
  const phase = h('p', { class: 'phase', role: 'status' });
  const current = h('p', { class: 'current' });
  const counts = h('p', { class: 'muted' });
  const pauseBtn = h('button', { type: 'button', class: 'btn btn-secondary' });
  const cancelBtn = h('button', { type: 'button', class: 'btn btn-danger' }, t('cancel'));
  const showWinBtn = h('button', { type: 'button', class: 'btn btn-ghost', hidden: true }, t('showCaptureWindow'));
  const permBox = h('div', { class: 'card card-warn', hidden: true, role: 'alert' });
  const fatalBox = h('p', { class: 'card card-error', role: 'alert', hidden: true });
  let lastError = '';
  const runPanel = h(
    'section',
    { class: 'card run-panel', 'aria-labelledby': 'run-title', hidden: true },
    h('h2', { id: 'run-title' }, t('runTitle')),
    bar,
    phase,
    current,
    counts,
    h('p', { class: 'hint' }, t('runKeepVisible')),
    h('div', { class: 'actions' }, pauseBtn, cancelBtn, showWinBtn),
    permBox,
  );
  page.append(runPanel, fatalBox);

  pauseBtn.addEventListener('click', () => {
    const r = app.run;
    if (!r || r.batchId !== batchId) return;
    if (r.runner.isPaused) r.runner.resume();
    else r.runner.pause();
    renderRun();
  });
  cancelBtn.addEventListener('click', () => {
    const r = app.run;
    if (!r || r.batchId !== batchId) return;
    if (!confirm(t('confirmCancel'))) return;
    r.runner.cancel();
    r.askAllUrls?.({ granted: false, added: false });
    announce(t('cancelling'));
  });
  showWinBtn.addEventListener('click', async () => {
    const { loadContext } = await import('../capture/window');
    const ctx = await loadContext(batchId);
    if (ctx) await chrome.windows.update(ctx.windowId, { focused: true, state: 'normal' }).catch(() => undefined);
  });

  function renderRun() {
    const r = app.run && app.run.batchId === batchId ? app.run : null;
    fatalBox.hidden = !lastError;
    fatalBox.textContent = lastError ? t('runFatal', [lastError]) : '';
    runPanel.hidden = !r;
    if (!r || !r.progress) return;
    const p = r.progress;
    const done = p.ok + p.failed;
    bar.setAttribute('aria-valuemax', String(p.total));
    bar.setAttribute('aria-valuenow', String(done));
    bar.setAttribute('aria-valuetext', t('runCountsShort', [done, p.total]));
    (bar.firstElementChild as HTMLElement).style.width = `${p.total ? Math.round((done / p.total) * 100) : 0}%`;
    phase.textContent = phaseText(p);
    clear(current);
    if (p.current) current.append(h('strong', null, p.current.title || displayPath(p.current.url)), ' ', h('span', { class: 'muted' }, p.current.url));
    counts.textContent = [t('runCounts', [p.ok, p.failed, Math.max(0, p.total - done)]), p.etaMs !== null && p.total - done > 0 ? t('eta', [formatDuration(p.etaMs)]) : ''].filter(Boolean).join(' · ');
    pauseBtn.textContent = r.runner.isPaused ? t('resume') : t('pause');
    showWinBtn.hidden = p.phase !== 'hidden';
    permBox.hidden = !r.askAllUrls;
    if (r.askAllUrls) renderPermBox();
  }

  function renderPermBox() {
    clear(permBox);
    const go = h('button', { type: 'button', class: 'btn btn-primary' }, t('grantAndContinue'));
    const stop = h('button', { type: 'button', class: 'btn btn-secondary' }, t('stopBatch'));
    go.addEventListener('click', () => {
      const hadAll = state.hasAll;
      // primeira coisa do clique: o pedido (gesto do usuário)
      void chrome.permissions.request({ origins: ['<all_urls>'] }).then(
        (granted) => app.run?.askAllUrls?.({ granted, added: granted && !hadAll }),
        () => app.run?.askAllUrls?.({ granted: false, added: false }),
      );
    });
    stop.addEventListener('click', () => app.run?.askAllUrls?.({ granted: false, added: false }));
    permBox.append(h('p', null, icon('warn'), ' ', t('lostAccessText', [startHost])), h('p', { class: 'hint' }, t('allUrlsExplain')), h('div', { class: 'actions' }, go, stop));
  }

  // ------------------------------------------------------------ exportação
  const zipFmtPng = h('input', { type: 'radio', name: 'zipfmt', id: 'zip-png', value: 'png', checked: s.format !== 'jpeg' });
  const zipFmtJpg = h('input', { type: 'radio', name: 'zipfmt', id: 'zip-jpg', value: 'jpeg', checked: s.format === 'jpeg' });
  const exportProgress = h('p', { class: 'muted', role: 'status' });
  const exportError = h('p', { class: 'card card-error', role: 'alert', hidden: true });
  const exportSignal = { aborted: false };
  const zipBtn = busyButton(
    t('downloadZip'),
    s.format === 'pdf' ? 'btn btn-secondary' : 'btn btn-primary',
    async () => {
      const files = await exportZip({
        batch: batch!,
        items,
        format: zipFmtJpg.checked ? 'jpeg' : 'png',
        jpegQuality: s.jpegQuality,
        signal: exportSignal,
        onProgress: (d, n) => (exportProgress.textContent = t('exportProgress', [d, n])),
      });
      for (const f of files) downloadBlob(f);
      exportProgress.textContent = files.length > 1 ? t('exportDoneVolumes', [files.length]) : t('downloadStarted');
      announce(exportProgress.textContent);
    },
    exportError,
  );
  const pdfBtn = busyButton(
    t('downloadPdf'),
    s.format === 'pdf' ? 'btn btn-primary' : 'btn btn-secondary',
    async () => {
      const f = await exportPdf({
        batch: batch!,
        items,
        jpegQuality: s.jpegQuality,
        signal: exportSignal,
        onProgress: (d, n) => (exportProgress.textContent = t('exportPdfProgress', [d, n])),
      });
      downloadBlob(f);
      exportProgress.textContent = t('downloadStarted');
      announce(exportProgress.textContent);
    },
    exportError,
  );
  const retryFailedBtn = h('button', { type: 'button', class: 'btn btn-ghost' });
  const exportPanel = h(
    'section',
    { class: 'card', 'aria-labelledby': 'export-title' },
    h('h2', { id: 'export-title' }, t('exportTitle')),
    h('fieldset', { class: 'inline' }, h('legend', null, t('zipImagesLegend')), h('div', { class: 'radios' }, h('div', { class: 'radio' }, zipFmtPng, h('label', { for: 'zip-png' }, 'PNG')), h('div', { class: 'radio' }, zipFmtJpg, h('label', { for: 'zip-jpg' }, 'JPEG')))),
    h('p', { class: 'hint' }, t('exportHint')),
    h('div', { class: 'actions' }, zipBtn, pdfBtn, retryFailedBtn),
    exportProgress,
    exportError,
  );
  page.append(exportPanel);

  // ------------------------------------------------------------ revisão
  const summary = h('p', { class: 'summary-line' });
  const grid = h('ul', { class: 'grid', 'aria-label': t('reviewLabel') });
  page.append(h('section', { 'aria-labelledby': 'review-title' }, h('h2', { id: 'review-title' }, t('reviewTitle')), summary, grid));
  const cards = new Map<string, { el: HTMLLIElement; key: string }>();

  const running = () => Boolean(app.run && app.run.batchId === batchId);
  const busyElsewhere = () => Boolean(app.run && app.run.batchId !== batchId);

  async function thumbFor(it: CaptureItem): Promise<string | null> {
    const key = `${it.id}:${it.rev}:${it.capturedAt || 0}`;
    const have = thumbUrls.get(key);
    if (have) return have;
    const blob = await getThumb(it.id);
    if (!blob) return null;
    const u = URL.createObjectURL(blob);
    thumbUrls.set(key, u);
    return u;
  }

  function statusChip(it: CaptureItem) {
    if (it.status === 'ok') return h('span', { class: 'status status-ok' }, icon('check'), ' ', t('statusOk'));
    if (it.status === 'failed') return h('span', { class: 'status status-failed' }, icon('x'), ' ', failText(it));
    if (it.status === 'capturing') return h('span', { class: 'status status-busy' }, icon('spin'), ' ', t('statusCapturing'));
    return h('span', { class: 'status' }, icon('clock'), ' ', t('statusPending'));
  }

  async function card(it: CaptureItem): Promise<HTMLLIElement> {
    const title = it.title || displayPath(it.url);
    const thumbUrl = it.status === 'ok' ? await thumbFor(it) : null;
    const thumb = thumbUrl
      ? h('img', { src: thumbUrl, alt: '', class: 'card-thumb', loading: 'lazy' })
      : h('div', { class: 'card-thumb card-thumb-empty', 'aria-hidden': 'true' }, icon(it.status === 'failed' ? 'warn' : 'image'));
    const actions = h('div', { class: 'card-actions' });
    const locked = running() || busyElsewhere();
    if (it.status === 'ok') {
      actions.append(h('a', { href: `#/editor/${batchId}/${it.id}`, class: 'btn btn-ghost btn-small', 'aria-label': t('openEditorAria', [title]) }, t('openEditor')));
    }
    if (it.status === 'ok' || it.status === 'failed') {
      const re = h('button', { type: 'button', class: 'btn btn-ghost btn-small', disabled: locked, 'aria-label': t('recaptureAria', [title]) }, it.status === 'failed' ? t('tryAgain') : t('recapture'));
      re.addEventListener('click', () => recapture([it]));
      const rm = h('button', { type: 'button', class: 'btn btn-ghost btn-small', disabled: locked, 'aria-label': t('removeAria', [title]) }, t('remove'));
      rm.addEventListener('click', () => void remove(it));
      actions.append(re, rm);
    }
    const notes = it.status === 'ok' ? noteTexts(it) : [];
    return h(
      'li',
      { class: `grid-card card-${it.status}` },
      thumb,
      h(
        'div',
        { class: 'card-body' },
        h('p', { class: 'card-title' }, `${it.n}. ${title}`),
        h('p', { class: 'card-path' }, displayPath(it.url)),
        statusChip(it),
        notes.length ? h('p', { class: 'muted small' }, notes.join(' ')) : null,
      ),
      actions,
    );
  }

  async function renderGrid() {
    const ok = items.filter((i) => i.status === 'ok').length;
    const failed = items.filter((i) => i.status === 'failed').length;
    summary.textContent = t('reviewSummary', [formatNumber(items.length), ok, failed]);
    const seen = new Set<string>();
    let prev: HTMLLIElement | null = null;
    for (const it of items) {
      seen.add(it.id);
      const key = `${it.n}|${it.status}|${it.rev}|${it.reason || ''}|${it.capturedAt || 0}|${running()}|${busyElsewhere()}`;
      const have = cards.get(it.id);
      let el: HTMLLIElement;
      if (have && have.key === key) el = have.el;
      else {
        el = await card(it);
        if (!alive) return;
        if (have) have.el.replaceWith(el);
        cards.set(it.id, { el, key });
      }
      // ordem certa no DOM
      const want: Element | null = prev ? prev.nextElementSibling : grid.firstElementChild;
      if (want !== el) grid.insertBefore(el, want);
      prev = el;
    }
    for (const [id, c] of cards) {
      if (!seen.has(id)) {
        c.el.remove();
        cards.delete(id);
      }
    }
    const hasOk = ok > 0;
    zipBtn.disabled = running() || !hasOk;
    pdfBtn.disabled = running() || !hasOk;
    exportPanel.hidden = false;
    retryFailedBtn.hidden = failed === 0 || running();
    retryFailedBtn.textContent = t('retryFailed', [failed]);
    retryFailedBtn.disabled = busyElsewhere();
  }

  retryFailedBtn.addEventListener('click', () => recapture(items.filter((i) => i.status === 'failed')));

  function recapture(targets: CaptureItem[]) {
    if (!targets.length || app.run) return;
    const subdomain = targets.some((it) => {
      try {
        return new URL(it.url).host !== startHost;
      } catch {
        return false;
      }
    });
    const mode: 'own-tab' | 'new-tab' = subdomain || !state.sourceOk ? 'new-tab' : 'own-tab';
    const hadAll = state.hasAll;
    const ask =
      mode === 'new-tab' && !hadAll
        ? chrome.permissions.request({ origins: ['<all_urls>'] }).then(
            (granted) => ({ granted, added: granted }),
            () => ({ granted: false, added: false }),
          )
        : Promise.resolve({ granted: true, added: false });
    void ask.then(async (perm) => {
      if (!perm.granted) {
        exportError.hidden = false;
        exportError.textContent = t('allUrlsDenied');
        return;
      }
      for (const it of targets) {
        it.status = 'pending';
        it.reason = undefined;
        it.detail = undefined;
      }
      await putItems(targets);
      const canPrecheck = mode === 'own-tab' && (await hasSite(batch!.startUrl, false));
      await startRun(batch!, targets, { mode, canPrecheck, removeAllUrls: perm.added });
      subscribe();
      await refresh();
    });
  }

  async function remove(it: CaptureItem) {
    if (running()) return;
    if (!confirm(t('confirmRemove', [it.title || displayPath(it.url)]))) return;
    await deleteItem(it.id);
    items = items.filter((x) => x.id !== it.id);
    items.forEach((x, i) => (x.n = i + 1));
    await putItems(items);
    batch!.itemIds = items.map((x) => x.id);
    await putBatch(batch!);
    announce(t('removed'));
    await renderGrid();
  }

  async function refresh() {
    if (!alive) return;
    batch = (await getBatch(batchId)) || batch;
    items = await getItems(batchId);
    if (!alive) return;
    renderRun();
    await renderGrid();
  }

  // atualizações do lote em andamento (com no máximo uma atualização por quadro)
  let pending = false;
  const onRun = () => {
    const err = app.run && app.run.batchId === batchId ? app.run.progress?.error : undefined;
    if (err) lastError = err;
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      void refresh();
    });
  };
  let subscribed: Set<() => void> | null = null;
  function subscribe() {
    if (app.run && app.run.batchId === batchId && subscribed !== app.run.listeners) {
      subscribed?.delete(onRun);
      subscribed = app.run.listeners;
      subscribed.add(onRun);
    }
  }
  subscribe();

  async function refreshState() {
    let ok = false;
    if (batch!.sourceTabId !== undefined) {
      const tab = await chrome.tabs.get(batch!.sourceTabId).catch(() => undefined);
      try {
        ok = Boolean(tab?.url) && new URL(tab!.url!).origin === batch!.origin;
      } catch {
        ok = false;
      }
    }
    state.sourceOk = ok;
    state.hasAll = await hasOrigins(['<all_urls>']);
  }
  const timer = window.setInterval(() => void refreshState(), 2000);
  await refreshState();
  await refresh();

  return () => {
    alive = false;
    exportSignal.aborted = true;
    clearInterval(timer);
    subscribed?.delete(onRun);
    for (const u of thumbUrls.values()) URL.revokeObjectURL(u);
    thumbUrls.clear();
  };
}
