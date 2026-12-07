// Tela inicial: como usar, aviso de privacidade, padrões da captura avulsa e as capturas
// guardadas neste computador (abrir, apagar, espaço ocupado).

import type { Batch } from '../shared/types';
import { deleteBatch, getItems, getThumb, listBatches } from '../shared/db';
import { formatBytes, formatDateTime, t, tn } from '../shared/i18n';
import { clear, h, icon, announce } from './dom';
import { app, loadSettings, saveSettings } from './state';

export async function showHome(view: HTMLElement) {
  document.title = t('extShortName');
  const urls: string[] = [];
  const page = h('section', { class: 'page' });
  view.append(page);

  let shortcut = '';
  try {
    const cmds = await chrome.commands.getAll();
    shortcut = cmds.find((c) => c.name === '_execute_action')?.shortcut || '';
  } catch {
    shortcut = '';
  }

  page.append(
    h(
      'div',
      { class: 'hero' },
      h('p', { class: 'overline' }, h('span', { class: 'glow-dot', 'aria-hidden': 'true' }), t('extShortName')),
      h('h1', null, t('homeTitle')),
      h('p', { class: 'lead' }, t('homeLead')),
      h(
        'ol',
        { class: 'steps' },
        h('li', null, t('homeStep1')),
        h('li', null, t('homeStep2')),
        h('li', null, t('homeStep3')),
      ),
      h(
        'p',
        { class: 'shortcut' },
        shortcut ? [t('homeShortcut'), ' ', h('kbd', null, shortcut)] : t('homeNoShortcut'),
        ' ',
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-ghost btn-small',
            onclick: () => void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }),
          },
          t('homeChangeShortcut'),
        ),
      ),
    ),
    h('p', { class: 'card card-note', role: 'note' }, icon('warn'), ' ', t('privacyWarning')),
  );

  // padrões da captura avulsa
  const settings = await loadSettings();
  const hideFixed = h('input', { type: 'checkbox', id: 'home-hide-fixed', checked: settings.hideFixed });
  const closeCookies = h('input', { type: 'checkbox', id: 'home-close-cookies', checked: settings.closeCookies });
  const saveDefaults = async () => {
    const s = await loadSettings();
    s.hideFixed = hideFixed.checked;
    s.closeCookies = closeCookies.checked;
    await saveSettings(s);
    announce(t('savedDefaults'));
  };
  hideFixed.addEventListener('change', () => void saveDefaults());
  closeCookies.addEventListener('change', () => void saveDefaults());
  page.append(
    h(
      'section',
      { class: 'card', 'aria-labelledby': 'defaults-title' },
      h('h2', { id: 'defaults-title' }, t('defaultsTitle')),
      h('p', { class: 'muted' }, t('defaultsText')),
      h('div', { class: 'check' }, hideFixed, h('label', { for: 'home-hide-fixed' }, t('optHideFixed'))),
      h('div', { class: 'check' }, closeCookies, h('label', { for: 'home-close-cookies' }, t('optCloseCookies'))),
      h('p', { class: 'hint' }, t('optCloseCookiesHint')),
    ),
  );

  // capturas guardadas
  const listBox = h('div', { class: 'history' });
  const usage = h('p', { class: 'muted' });
  const clearAll = h('button', { type: 'button', class: 'btn btn-danger btn-small' }, t('deleteAll'));
  page.append(
    h(
      'section',
      { class: 'card', 'aria-labelledby': 'history-title' },
      h('div', { class: 'section-head' }, h('h2', { id: 'history-title' }, t('historyTitle')), clearAll),
      usage,
      listBox,
    ),
  );

  async function refresh() {
    for (const u of urls.splice(0)) URL.revokeObjectURL(u);
    clear(listBox);
    const batches = await listBatches();
    clearAll.hidden = batches.length === 0;
    try {
      const est = await navigator.storage.estimate();
      usage.textContent = t('storageUsed', [formatBytes(est.usage || 0)]);
    } catch {
      usage.textContent = '';
    }
    if (!batches.length) {
      listBox.append(h('p', { class: 'empty' }, t('historyEmpty')));
      return;
    }
    const ul = h('ul', { class: 'history-list' });
    listBox.append(ul);
    for (const b of batches) ul.append(await row(b));
  }

  async function row(b: Batch): Promise<HTMLLIElement> {
    const items = await getItems(b.id);
    const ok = items.filter((i) => i.status === 'ok').length;
    const first = items.find((i) => i.status === 'ok');
    const thumbBlob = first ? await getThumb(first.id) : undefined;
    let thumb: HTMLElement;
    if (thumbBlob) {
      const u = URL.createObjectURL(thumbBlob);
      urls.push(u);
      thumb = h('img', { src: u, alt: '', class: 'history-thumb', loading: 'lazy' });
    } else thumb = h('div', { class: 'history-thumb history-thumb-empty', 'aria-hidden': 'true' }, icon('image'));
    let host = b.origin;
    try {
      host = new URL(b.startUrl).host;
    } catch {
      // mantém a origem
    }
    const href = b.kind === 'single' ? `#/captura/${b.id}` : `#/lote/${b.id}`;
    const kind = b.kind === 'single' ? t('kindSingle') : tn('kindSite', items.length);
    const state = b.state === 'running' && app.run?.batchId !== b.id ? t('stateInterrupted') : b.state === 'cancelled' ? t('stateCancelled') : '';
    const del = h('button', { type: 'button', class: 'btn btn-ghost btn-small', 'aria-label': t('deleteBatchAria', [b.title || host]) }, t('delete'));
    del.addEventListener('click', async () => {
      if (app.run?.batchId === b.id) return;
      if (!confirm(t('confirmDeleteBatch'))) return;
      await deleteBatch(b.id);
      announce(t('deleted'));
      await refresh();
    });
    del.disabled = app.run?.batchId === b.id;
    return h(
      'li',
      { class: 'history-row' },
      thumb,
      h(
        'div',
        { class: 'history-info' },
        h('a', { href, class: 'history-title' }, b.title || host),
        h('p', { class: 'muted small' }, [host, kind, b.kind === 'site' ? t('okCount', [ok]) : '', formatDateTime(b.createdAt), state].filter(Boolean).join(' · ')),
      ),
      del,
    );
  }

  clearAll.addEventListener('click', async () => {
    if (app.run) return;
    if (!confirm(t('confirmDeleteAll'))) return;
    for (const b of await listBatches()) await deleteBatch(b.id);
    announce(t('deleted'));
    await refresh();
  });

  await refresh();
  return () => {
    for (const u of urls.splice(0)) URL.revokeObjectURL(u);
  };
}
