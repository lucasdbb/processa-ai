// Página da extensão: roteamento por endereço (#/...), textos e recuperação de um lote
// interrompido (a página foi recarregada no meio da captura).

import { applyI18n, locale, t } from '../shared/i18n';
import { getBatch, getItems, putBatch, putItem } from '../shared/db';
import { allContexts, restoreContext } from '../capture/window';
import { clear, h, icon } from './dom';
import { app } from './state';
import { showHome } from './home';
import { showResult } from './result';
import { showDiscover } from './discover-view';
import { showBatch } from './batch-view';
import { showEditor } from '../editor/editor-view';

export type Cleanup = (() => void) | void;

let cleanup: Cleanup = undefined;
let renderToken = 0;

async function render() {
  const token = ++renderToken;
  if (typeof cleanup === 'function') cleanup();
  cleanup = undefined;
  const view = document.getElementById('view')!;
  clear(view);
  const hash = location.hash || '#/';
  let m: RegExpMatchArray | null;
  try {
    let c: Cleanup;
    if ((m = hash.match(/^#\/captura\/([\w-]+)$/))) c = await showResult(view, m[1]);
    else if ((m = hash.match(/^#\/descobrir\/([\w-]+)$/))) c = await showDiscover(view, m[1]);
    else if ((m = hash.match(/^#\/lote\/([\w-]+)$/))) c = await showBatch(view, m[1]);
    else if ((m = hash.match(/^#\/editor\/([\w-]+)\/([\w-]+)$/))) c = await showEditor(view, m[1], m[2]);
    else c = await showHome(view);
    if (token !== renderToken) {
      if (typeof c === 'function') c();
      return;
    }
    cleanup = c;
  } catch (e) {
    if (token !== renderToken) return;
    clear(view);
    view.append(
      h(
        'section',
        { class: 'page' },
        h('h1', null, t('errorTitle')),
        h('p', { class: 'card card-error', role: 'alert' }, icon('warn'), ' ', t('errorText'), ' ', h('code', null, e instanceof Error ? e.message : String(e))),
        h('p', null, h('a', { href: '#/', class: 'btn btn-secondary' }, t('backHome'))),
      ),
    );
  }
  const h1 = view.querySelector('h1');
  if (h1) {
    h1.tabIndex = -1;
    h1.focus({ preventScroll: true });
  }
  window.scrollTo(0, 0);
}

/** A página foi recarregada com um lote em andamento: arruma a janela de captura e marca o lote. */
async function recoverInterrupted() {
  const me = await chrome.tabs.getCurrent().catch(() => undefined);
  if (!me?.id) return;
  for (const ctx of await allContexts()) {
    if (ctx.appTabId !== me.id) continue;
    await restoreContext(ctx).catch(() => undefined);
    const batch = await getBatch(ctx.batchId);
    if (batch && batch.state === 'running') {
      for (const it of await getItems(batch.id)) {
        if (it.status === 'pending' || it.status === 'capturing') {
          it.status = 'failed';
          it.reason = 'cancelled';
          await putItem(it);
        }
      }
      batch.state = 'cancelled';
      await putBatch(batch);
    }
  }
}

document.documentElement.lang = locale();
applyI18n();
window.addEventListener('hashchange', () => void render());
window.addEventListener('beforeunload', (e) => {
  if (app.run) {
    e.preventDefault();
    e.returnValue = '';
  }
});
void recoverInterrupted()
  .catch(() => undefined)
  .then(render);
