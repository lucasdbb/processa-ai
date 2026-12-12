// Subpáginas do site: busca (links da página, sitemap e rastreio leve), árvore por
// caminho com busca e seleção, ajustes do lote e o botão de capturar.

import type { Batch, BatchFormat, CaptureItem, DiscoveryResult, FoundPage, Settings, WidthPreset } from '../shared/types';
import { WIDTHS } from '../shared/types';
import { MAX_BATCH, MAX_DEPTH, WARN_BATCH } from '../shared/settings';
import { getBatch, getDiscovery, getItems, putBatch, putDiscovery, putItems } from '../shared/db';
import { formatDuration, formatNumber, t, tn } from '../shared/i18n';
import { uid } from '../shared/util';
import { discover } from '../discovery/discover';
import { buildTree, checkLimit, defaultSelection, displayPath, filterTree, groupState, treeOrder, type TreeGroup } from '../discovery/tree';
import { hasOrigins, hasSite, requestSite } from './permissions';
import { browserDeps } from './browser-discovery';
import { announce, clear, h, icon } from './dom';
import { app, loadSettings, saveSettings } from './state';
import { startRun } from './runs';

/** Tempo médio estimado por página (carregar, rolar, capturar, intervalo), sem a espera extra. */
const SECONDS_PER_PAGE = 9;

export function noteText(n: string): string {
  const [k, v] = [n.split(':')[0], n.split(':').slice(1).join(':')];
  switch (k) {
    case 'sem-permissao':
      return t('noteNoPermission');
    case 'robots-bloqueou':
      return tn('noteRobotsBlocked', Number(v), [v]);
    case 'robots-inacessivel':
      return t('noteRobotsUnavailable');
    case 'limite-de-rastreio':
      return t('noteCrawlLimit');
    case 'limite-de-paginas':
      return t('notePageLimit');
    case 'limite-de-sitemaps':
      return t('noteSitemapLimit');
    case 'interrompida':
      return t('noteDiscoveryStopped');
    case 'sitemap-fora':
      return t('noteSitemapOther', [v]);
    case 'sitemap-gz-invalido':
      return t('noteSitemapGzBad');
    default:
      return '';
  }
}

export async function showDiscover(view: HTMLElement, batchId: string) {
  const src = await getBatch(batchId);
  if (!src) throw new Error(t('notFound'));
  const [srcItem] = await getItems(batchId);
  const startUrl = src.startUrl;
  const startHost = new URL(startUrl).host;
  document.title = `${t('discoverTitle', [startHost])} · ${t('extShortName')}`;
  const defaults = await loadSettings();
  const saved = await getDiscovery(batchId);
  let result: DiscoveryResult | null = saved?.result ?? null;
  let tree: TreeGroup[] = [];
  let selected = new Set<string>();
  let query = '';
  let alive = true;
  let discovering: { aborted: boolean } | null = null;
  const state = { sourceOk: false, hasAll: false, hasSiteNow: false };

  const page = h('section', { class: 'page page-wide' });
  view.append(page);
  page.append(
    h('p', { class: 'overline' }, h('span', { class: 'glow-dot', 'aria-hidden': 'true' }), t('discoverOverline')),
    h('h1', null, t('discoverTitle', [startHost])),
    h('p', { class: 'muted' }, t('discoverLead'), ' ', h('a', { href: `#/captura/${batchId}` }, t('backToCapture'))),
  );

  // ------------------------------------------------------------ busca
  const depthSel = h('select', { id: 'depth' });
  for (let d = 1; d <= MAX_DEPTH; d++) depthSel.append(h('option', { value: String(d), selected: d === (saved?.depth ?? defaults.depth) }, t(d === 1 ? 'depthPageOnly' : 'depthLevels', [d])));
  const subs = h('input', { type: 'checkbox', id: 'subdomains', checked: saved?.subdomains ?? defaults.subdomains });
  const findBtn = h('button', { type: 'button', class: 'btn btn-primary' }, t('findSubpages'));
  const linksOnlyBtn = h('button', { type: 'button', class: 'btn btn-ghost' }, t('useLinksOnly'));
  const stopBtn = h('button', { type: 'button', class: 'btn btn-secondary', hidden: true }, t('stop'));
  const progress = h('p', { class: 'progress-text', role: 'status', hidden: true });
  const permText = h('p', { class: 'hint' });
  page.append(
    h(
      'section',
      { class: 'card', 'aria-labelledby': 'find-title' },
      h('h2', { id: 'find-title' }, t('findTitle')),
      h('div', { class: 'form-row' }, h('label', { for: 'depth' }, t('depthLabel')), depthSel),
      h('div', { class: 'check' }, subs, h('label', { for: 'subdomains' }, t('subdomainsLabel'))),
      h('p', { class: 'hint' }, t('subdomainsHint')),
      permText,
      h('div', { class: 'actions' }, findBtn, linksOnlyBtn, stopBtn),
      progress,
    ),
  );

  async function refreshPermText() {
    state.hasSiteNow = await hasSite(startUrl, subs.checked);
    permText.textContent = state.hasSiteNow ? t('permSiteGranted', [startHost]) : t('permSiteExplain', [startHost]);
  }

  async function runDiscovery(canFetch: boolean) {
    discovering = { aborted: false };
    findBtn.disabled = true;
    linksOnlyBtn.disabled = true;
    stopBtn.hidden = false;
    progress.hidden = false;
    progress.textContent = t('discoverStarting');
    const depth = Number(depthSel.value);
    try {
      const r = await discover(
        {
          startUrl,
          startTitle: srcItem?.title,
          pageLinks: srcItem?.links || [],
          depth,
          subdomains: subs.checked,
          canFetch,
          signal: discovering,
          onProgress: (p) => {
            if (!alive) return;
            progress.textContent =
              p.phase === 'sitemap'
                ? t('discoverSitemap', [p.sitemaps, formatNumber(p.found)])
                : p.phase === 'crawl'
                  ? t('discoverCrawl', [p.crawled, formatNumber(p.found)])
                  : tn('discoverFound', p.found, [formatNumber(p.found)]);
          },
        },
        browserDeps,
      );
      await putDiscovery({ batchId, at: Date.now(), depth, subdomains: subs.checked, canFetch, result: r });
      if (!alive) return;
      result = r;
      const s = currentSettings();
      s.depth = depth;
      s.subdomains = subs.checked;
      await saveSettings(s);
      rebuild(true);
      progress.textContent = tn('discoverDone', r.pages.length, [formatNumber(r.pages.length)]);
      announce(progress.textContent);
    } catch (e) {
      progress.textContent = `${t('discoverError')} ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      discovering = null;
      findBtn.disabled = false;
      linksOnlyBtn.disabled = false;
      stopBtn.hidden = true;
    }
  }

  findBtn.addEventListener('click', () => {
    // o pedido de permissão tem de ser a primeira coisa do clique (gesto do usuário)
    void requestSite(startUrl, subs.checked).then(async (granted) => {
      await refreshPermText();
      await runDiscovery(granted);
    });
  });
  linksOnlyBtn.addEventListener('click', () => void runDiscovery(false));
  stopBtn.addEventListener('click', () => {
    if (discovering) discovering.aborted = true;
  });
  subs.addEventListener('change', () => void refreshPermText());

  // ------------------------------------------------------------ resultado
  const summary = h('div', { class: 'summary' });
  const search = h('input', { type: 'search', id: 'page-search', autocomplete: 'off', placeholder: t('searchPlaceholder') });
  const selAll = h('button', { type: 'button', class: 'btn btn-ghost btn-small' }, t('selectVisible'));
  const selNone = h('button', { type: 'button', class: 'btn btn-ghost btn-small' }, t('selectNone'));
  const counter = h('p', { class: 'counter', 'aria-live': 'polite' });
  const treeBox = h('div', { class: 'tree' });
  const resultsCard = h(
    'section',
    { class: 'card', 'aria-labelledby': 'pages-title', hidden: true },
    h('h2', { id: 'pages-title' }, t('pagesTitle')),
    summary,
    h(
      'div',
      { class: 'toolbar' },
      h('label', { for: 'page-search', class: 'visually-hidden' }, t('searchLabel')),
      search,
      selAll,
      selNone,
      counter,
    ),
    treeBox,
  );
  page.append(resultsCard);

  const rowChecks = new Map<string, HTMLInputElement>();
  const groupChecks: Array<{ input: HTMLInputElement; group: TreeGroup }> = [];

  function groupLabel(g: TreeGroup): string {
    if (!g.segment) return g.host ? g.host : t('groupRoot');
    return `${g.host}/${g.segment}`;
  }

  function sourceChips(p: FoundPage) {
    return p.sources.map((s) => h('span', { class: 'chip' }, t(s === 'page' ? 'srcPage' : s === 'sitemap' ? 'srcSitemap' : 'srcCrawl')));
  }

  function rebuild(resetSelection: boolean) {
    if (!result) return;
    tree = buildTree(result.pages, startUrl);
    if (resetSelection) selected = defaultSelection(tree, Number(limitInput.value) || defaults.batchLimit, startUrl);
    resultsCard.hidden = false;
    renderSummary();
    renderTree();
    syncChecks();
  }

  function renderSummary() {
    clear(summary);
    if (!result) return;
    const ex = result.excluded;
    summary.append(h('p', null, h('strong', null, tn('pagesFound', result.pages.length, [formatNumber(result.pages.length)]))));
    const lines: string[] = [];
    if (ex.danger) lines.push(tn('excludedDanger', ex.danger));
    if (ex.file) lines.push(tn('excludedFile', ex.file));
    if (ex.external) lines.push(tn('excludedExternal', ex.external));
    if (ex.scheme) lines.push(tn('excludedScheme', ex.scheme));
    if (lines.length) summary.append(h('ul', { class: 'excluded' }, lines.map((l) => h('li', null, l))));
    if (result.dangerSamples.length) {
      summary.append(h('details', { class: 'danger-samples' }, h('summary', null, t('dangerSamplesTitle')), h('ul', null, result.dangerSamples.map((u) => h('li', null, h('code', null, u))))));
    }
    const notes = result.notes.map(noteText).filter(Boolean);
    if (notes.length) summary.append(h('ul', { class: 'notes muted' }, notes.map((n) => h('li', null, n))));
    if (result.sitemaps.length) summary.append(h('p', { class: 'muted small' }, t('sitemapsRead', [result.sitemaps.length, result.crawled])));
    else if (result.crawled) summary.append(h('p', { class: 'muted small' }, t('crawledOnly', [result.crawled])));
  }

  function renderTree() {
    clear(treeBox);
    rowChecks.clear();
    groupChecks.length = 0;
    const visible = filterTree(tree, query);
    if (!visible.length) {
      treeBox.append(h('p', { class: 'empty' }, query ? t('searchEmpty') : t('noPages')));
      return;
    }
    visible.forEach((g, gi) => {
      const gid = `grp-${gi}`;
      const gInput = h('input', { type: 'checkbox', id: gid, 'aria-describedby': `${gid}-count` });
      gInput.addEventListener('change', () => {
        for (const p of g.pages) {
          if (gInput.checked) selected.add(p.url);
          else selected.delete(p.url);
        }
        syncChecks();
      });
      groupChecks.push({ input: gInput, group: g });
      const list = h('ul', { class: 'tree-pages', id: `${gid}-list` });
      const toggle = h('button', { type: 'button', class: 'tree-toggle', 'aria-expanded': 'true', 'aria-controls': `${gid}-list`, 'aria-label': t('toggleGroup', [groupLabel(g)]) }, icon('chevron'));
      toggle.addEventListener('click', () => {
        const open = toggle.getAttribute('aria-expanded') === 'true';
        toggle.setAttribute('aria-expanded', open ? 'false' : 'true');
        list.hidden = open;
      });
      g.pages.forEach((p, pi) => {
        const pid = `${gid}-p${pi}`;
        const input = h('input', { type: 'checkbox', id: pid });
        input.addEventListener('change', () => {
          if (input.checked) selected.add(p.url);
          else selected.delete(p.url);
          syncChecks();
        });
        rowChecks.set(p.url, input);
        list.append(
          h(
            'li',
            { class: 'tree-row' },
            input,
            h('label', { for: pid }, h('span', { class: 'row-title' }, p.title || displayPath(p.url)), h('span', { class: 'row-path' }, `${new URL(p.url).host === startHost ? '' : new URL(p.url).host}${displayPath(p.url)}`)),
            h('span', { class: 'chips' }, sourceChips(p)),
          ),
        );
      });
      treeBox.append(
        h(
          'div',
          { class: 'tree-group' },
          h('div', { class: 'tree-group-head' }, toggle, gInput, h('label', { for: gid }, groupLabel(g)), h('span', { class: 'muted small', id: `${gid}-count` }, t('groupCount', [g.pages.length]))),
          list,
        ),
      );
    });
  }

  function syncChecks() {
    for (const [url, input] of rowChecks) input.checked = selected.has(url);
    for (const { input, group } of groupChecks) {
      const st = groupState(group, selected);
      input.checked = st === 'all';
      input.indeterminate = st === 'some';
    }
    updateBar();
  }

  let searchTimer = 0;
  search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      query = search.value;
      renderTree();
      syncChecks();
    }, 150);
  });
  selAll.addEventListener('click', () => {
    for (const p of treeOrder(filterTree(tree, query))) selected.add(p.url);
    syncChecks();
  });
  selNone.addEventListener('click', () => {
    selected.clear();
    syncChecks();
  });

  // ------------------------------------------------------------ ajustes do lote
  const fmt = (v: BatchFormat, label: string) =>
    h('div', { class: 'radio' }, h('input', { type: 'radio', name: 'format', id: `fmt-${v}`, value: v, checked: defaults.format === v }), h('label', { for: `fmt-${v}` }, label));
  const wid = (v: WidthPreset, label: string) =>
    h('div', { class: 'radio' }, h('input', { type: 'radio', name: 'width', id: `w-${v}`, value: v, checked: defaults.width === v }), h('label', { for: `w-${v}` }, label));
  const quality = h('input', { type: 'range', id: 'quality', min: '10', max: '100', step: '5', value: String(defaults.jpegQuality) });
  const qualityOut = h('output', { for: 'quality', id: 'quality-out' }, `${defaults.jpegQuality}%`);
  const qualityRow = h('div', { class: 'form-row' }, h('label', { for: 'quality' }, t('jpegQuality')), quality, qualityOut);
  const wait = h('input', { type: 'number', id: 'wait', min: '0', max: '10', step: '0.5', value: String(defaults.extraWaitMs / 1000), inputmode: 'decimal' });
  const hideFixed = h('input', { type: 'checkbox', id: 'hide-fixed', checked: defaults.hideFixed });
  const closeCookies = h('input', { type: 'checkbox', id: 'close-cookies', checked: defaults.closeCookies });
  const limitInput = h('input', { type: 'number', id: 'limit', min: '1', max: String(MAX_BATCH), step: '1', value: String(defaults.batchLimit), inputmode: 'numeric' });
  page.append(
    h(
      'section',
      { class: 'card', 'aria-labelledby': 'settings-title' },
      h('h2', { id: 'settings-title' }, t('settingsTitle')),
      h(
        'fieldset',
        null,
        h('legend', null, t('formatLegend')),
        h('div', { class: 'radios' }, fmt('png', t('formatPng')), fmt('jpeg', t('formatJpeg')), fmt('pdf', t('formatPdf'))),
        h('p', { class: 'hint' }, t('formatHint')),
      ),
      qualityRow,
      h(
        'fieldset',
        null,
        h('legend', null, t('widthLegend')),
        h('div', { class: 'radios' }, wid('desktop', t('widthDesktop', [WIDTHS.desktop])), wid('tablet', t('widthTablet', [WIDTHS.tablet])), wid('mobile', t('widthMobile', [WIDTHS.mobile]))),
        h('p', { class: 'hint' }, t('widthHint')),
      ),
      h('div', { class: 'form-row' }, h('label', { for: 'wait' }, t('waitLabel')), wait, h('span', { class: 'muted small' }, t('secondsUnit'))),
      h('div', { class: 'check' }, hideFixed, h('label', { for: 'hide-fixed' }, t('optHideFixed'))),
      h('div', { class: 'check' }, closeCookies, h('label', { for: 'close-cookies' }, t('optCloseCookies'))),
      h('p', { class: 'hint' }, t('optCloseCookiesHint')),
      h('div', { class: 'form-row' }, h('label', { for: 'limit' }, t('limitLabel')), limitInput, h('span', { class: 'muted small' }, t('limitHint', [MAX_BATCH]))),
    ),
  );

  function currentSettings(): Settings {
    const format = (page.querySelector<HTMLInputElement>('input[name="format"]:checked')?.value || 'png') as BatchFormat;
    const width = (page.querySelector<HTMLInputElement>('input[name="width"]:checked')?.value || 'desktop') as WidthPreset;
    return {
      format,
      jpegQuality: Number(quality.value),
      width,
      extraWaitMs: Math.round(Math.min(10, Math.max(0, Number(wait.value) || 0)) * 1000),
      hideFixed: hideFixed.checked,
      closeCookies: closeCookies.checked,
      depth: Number(depthSel.value),
      subdomains: subs.checked,
      batchLimit: Math.min(MAX_BATCH, Math.max(1, Math.round(Number(limitInput.value) || defaults.batchLimit))),
    };
  }

  function onSettingsChange() {
    const s = currentSettings();
    qualityRow.hidden = s.format === 'png';
    qualityOut.textContent = `${s.jpegQuality}%`;
    void saveSettings(s);
    updateBar();
  }
  for (const el of page.querySelectorAll('input[name="format"], input[name="width"]')) el.addEventListener('change', onSettingsChange);
  for (const el of [quality, wait, hideFixed, closeCookies, limitInput]) el.addEventListener('input', onSettingsChange);
  qualityRow.hidden = defaults.format === 'png';

  // ------------------------------------------------------------ barra de captura
  const barText = h('p', { class: 'bar-text' });
  const barWarn = h('p', { class: 'bar-warn', role: 'status' });
  const modeText = h('p', { class: 'hint' });
  const trimBtn = h('button', { type: 'button', class: 'btn btn-ghost btn-small', hidden: true });
  const captureBtn = h('button', { type: 'button', class: 'btn btn-primary btn-large' });
  const barError = h('p', { class: 'card card-error', role: 'alert', hidden: true });
  page.append(h('div', { class: 'action-bar' }, h('div', { class: 'bar-info' }, barText, barWarn, modeText, trimBtn), captureBtn), barError);

  function selectedPages(): FoundPage[] {
    return treeOrder(tree).filter((p) => selected.has(p.url));
  }

  function needsNewTab(pages: FoundPage[]): 'subdomains' | 'source' | null {
    if (pages.some((p) => new URL(p.url).host !== startHost)) return 'subdomains';
    if (!state.sourceOk) return 'source';
    return null;
  }

  function updateBar() {
    const s = currentSettings();
    const pages = selectedPages();
    const lim = checkLimit(pages.length, s.batchLimit);
    barText.textContent = pages.length
      ? `${tn('selectedCount', pages.length, [formatNumber(pages.length)])} · ${t('estimate', [formatDuration(pages.length * (SECONDS_PER_PAGE * 1000 + s.extraWaitMs))])}`
      : t('selectedNone');
    counter.textContent = tn('selectedCount', pages.length, [formatNumber(pages.length)]);
    barWarn.textContent = lim.over ? t('overLimit', [lim.limit, MAX_BATCH]) : lim.warn ? t('bigBatch', [WARN_BATCH]) : '';
    trimBtn.hidden = !lim.over;
    trimBtn.textContent = t('keepFirst', [lim.limit]);
    const why = pages.length ? needsNewTab(pages) : null;
    modeText.textContent = !pages.length ? '' : why === 'subdomains' ? t('modeNewTabSubdomains') : why === 'source' ? t('modeNewTabSource') : t('modeOwnTab', [startHost]);
    if (why && state.hasAll) modeText.textContent += ` ${t('modeAllUrlsAlready')}`;
    captureBtn.textContent = pages.length ? tn('captureN', pages.length, [formatNumber(pages.length)]) : t('captureEmpty');
    captureBtn.disabled = !pages.length || lim.over || Boolean(app.run);
    if (app.run) barWarn.textContent = t('anotherRunning');
  }

  trimBtn.addEventListener('click', () => {
    const keep = selectedPages().slice(0, currentSettings().batchLimit);
    selected = new Set(keep.map((p) => p.url));
    syncChecks();
  });

  captureBtn.addEventListener('click', () => {
    const pages = selectedPages();
    if (!pages.length || app.run) return;
    const why = needsNewTab(pages);
    const mode: 'own-tab' | 'new-tab' = why ? 'new-tab' : 'own-tab';
    // pedido de permissão primeiro (precisa do gesto do clique)
    const ask: Promise<{ granted: boolean; added: boolean }> =
      mode === 'new-tab' && !state.hasAll
        ? chrome.permissions.request({ origins: ['<all_urls>'] }).then(
            (granted) => ({ granted, added: granted }),
            () => ({ granted: false, added: false }),
          )
        : Promise.resolve({ granted: true, added: false });
    void ask.then(async (perm) => {
      barError.hidden = true;
      if (!perm.granted) {
        barError.hidden = false;
        barError.textContent = t('allUrlsDenied');
        return;
      }
      const settings = currentSettings();
      await saveSettings(settings);
      const batch: Batch = {
        id: uid('b'),
        kind: 'site',
        createdAt: Date.now(),
        origin: new URL(startUrl).origin,
        startUrl,
        title: t('siteBatchTitle', [startHost]),
        settings,
        state: 'ready',
        itemIds: [],
        sourceTabId: src.sourceTabId,
        sourceBatchId: batchId,
      };
      const items: CaptureItem[] = pages.map((p, i) => ({ id: uid('i'), batchId: batch.id, n: i + 1, url: p.visit, title: p.title, status: 'pending', parts: [], rev: 0 }));
      batch.itemIds = items.map((i) => i.id);
      await putBatch(batch);
      await putItems(items);
      const canPrecheck = mode === 'own-tab' && (await hasSite(startUrl, false));
      await startRun(batch, items, { mode, canPrecheck, removeAllUrls: perm.added });
      location.hash = `#/lote/${batch.id}`;
    });
  });

  // estado da aba de origem e das permissões (o clique precisa decidir sem esperar)
  async function refreshState() {
    let ok = false;
    if (src!.sourceTabId !== undefined) {
      const tab = await chrome.tabs.get(src!.sourceTabId).catch(() => undefined);
      try {
        ok = Boolean(tab?.url) && new URL(tab!.url!).origin === new URL(startUrl).origin;
      } catch {
        ok = false;
      }
    }
    state.sourceOk = ok;
    state.hasAll = await hasOrigins(['<all_urls>']);
    if (alive) updateBar();
  }
  const timer = window.setInterval(() => void refreshState(), 2000);
  const onFocus = () => void refreshState();
  window.addEventListener('focus', onFocus);

  await refreshPermText();
  await refreshState();
  if (result) rebuild(true);
  else updateBar();

  return () => {
    alive = false;
    if (discovering) discovering.aborted = true;
    clearInterval(timer);
    window.removeEventListener('focus', onFocus);
  };
}
