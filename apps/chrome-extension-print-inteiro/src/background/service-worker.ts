// Service worker.
//   - Clique no ícone (ou Alt+Shift+W): captura a página atual inteira na hora, com o
//     activeTab que o clique concede, mostra o andamento no selo do ícone e abre o
//     resultado na página da extensão.
//   - Se a página da extensão fechar no meio de um lote do modo site, arruma a janela
//     de captura e devolve a aba do usuário (chrome.tabs.onRemoved).
//   - Na instalação, abre a página inicial com as instruções.
// Nada é enviado para fora do computador.

import type { Batch, CaptureItem } from '../shared/types';
import { putBatch, putItem, putPart, putThumb, getBatch, getItems } from '../shared/db';
import { sanitizeSettings } from '../shared/settings';
import { errText, sleep, uid } from '../shared/util';
import { CaptureError, captureTab, pageInfo } from '../capture/engine';
import { CaptureQueue } from '../capture/throttle';
import { allContexts, restoreContext } from '../capture/window';

const queue = new CaptureQueue();
const busyTabs = new Set<number>();

async function badge(tabId: number, text: string, color = '#4F46E5') {
  await chrome.action.setBadgeBackgroundColor({ tabId, color }).catch(() => undefined);
  await chrome.action.setBadgeText({ tabId, text }).catch(() => undefined);
}

async function loadSettings() {
  const r = await chrome.storage.local.get('settings');
  return sanitizeSettings(r.settings);
}

/** Espera a aba voltar a ser a ativa e visível (o usuário trocou de aba no meio). */
async function waitTabVisible(tabId: number) {
  await badge(tabId, '||', '#B45309');
  const until = Date.now() + 120000;
  while (Date.now() < until) {
    await sleep(700);
    const tab = await chrome.tabs.get(tabId).catch(() => undefined);
    if (!tab) throw new CaptureError('closed');
    if (!tab.active) continue;
    const info = await pageInfo(tabId).catch(() => null);
    if (info && !info.hidden) {
      await badge(tabId, '…');
      return;
    }
  }
  throw new CaptureError('capture', 'aba-escondida');
}

async function singleCapture(tab: chrome.tabs.Tab) {
  if (tab.id === undefined || busyTabs.has(tab.id)) return;
  const appUrl = chrome.runtime.getURL('app.html');
  if (tab.url && tab.url.startsWith(appUrl)) return;
  // aba que está num lote do modo site (atalho apertado na janela de captura): ignora
  if ((await allContexts()).some((c) => c.tabId === tab.id)) return;
  const tabId = tab.id;
  busyTabs.add(tabId);
  const settings = await loadSettings();
  const batchId = uid('b');
  const itemId = uid('i');
  let origin = '';
  try {
    origin = tab.url ? new URL(tab.url).origin : '';
  } catch {
    origin = '';
  }
  const batch: Batch = {
    id: batchId,
    kind: 'single',
    createdAt: Date.now(),
    origin,
    startUrl: tab.url || '',
    title: tab.title || '',
    settings,
    state: 'running',
    itemIds: [itemId],
    sourceTabId: tabId,
  };
  const item: CaptureItem = { id: itemId, batchId, n: 1, url: tab.url || '', title: tab.title || '', status: 'capturing', parts: [], rev: 0 };
  try {
    await badge(tabId, '…');
    await putBatch(batch);
    await putItem(item);
    const r = await captureTab({
      tabId,
      windowId: tab.windowId,
      hideFixed: settings.hideFixed,
      closeCookies: settings.closeCookies,
      queue,
      collectLinks: true,
      onProgress: (done, total, phase) => {
        if (phase === 'capture' && total > 0) void badge(tabId, `${Math.min(99, Math.round((done / total) * 100))}%`);
      },
      onHidden: () => waitTabVisible(tabId),
      stillActive: async () => (await chrome.tabs.get(tabId).catch(() => undefined))?.active === true,
      savePart: (index, blob, w, h) => putPart({ itemId, rev: 0, index, blob, w, h }),
      saveThumb: (blob) => putThumb(itemId, blob),
    });
    item.status = 'ok';
    item.url = r.url || item.url;
    item.title = r.title || item.title;
    item.parts = r.parts;
    item.cssWidth = r.cssWidth;
    item.scale = r.scale;
    item.height = r.height;
    item.truncated = r.truncated;
    item.notes = r.notes;
    item.links = r.links;
    item.capturedAt = Date.now();
    if (r.url) {
      try {
        batch.origin = new URL(r.url).origin;
        batch.startUrl = r.url;
      } catch {
        // mantém o da aba
      }
    }
    batch.title = item.title;
  } catch (e) {
    item.status = 'failed';
    item.reason = e instanceof CaptureError ? e.reason : 'capture';
    item.detail = (e instanceof CaptureError ? e.detail : errText(e)).slice(0, 300);
    item.parts = [];
  } finally {
    busyTabs.delete(tabId);
  }
  batch.state = 'done';
  await putItem(item);
  await putBatch(batch);
  await badge(tabId, '');
  await chrome.tabs.create({ url: `${appUrl}#/captura/${batchId}`, index: tab.index + 1, openerTabId: tabId, windowId: tab.windowId });
}

chrome.action.onClicked.addListener((tab) => {
  void singleCapture(tab).catch(async () => {
    if (tab.id !== undefined) {
      busyTabs.delete(tab.id);
      await badge(tab.id, '!', '#B91C1C');
    }
  });
});

// A página da extensão fechou com um lote em andamento: arruma a janela de captura.
chrome.tabs.onRemoved.addListener((tabId) => {
  void (async () => {
    for (const ctx of await allContexts()) {
      if (ctx.appTabId !== tabId) continue;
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
  })();
});

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') void chrome.tabs.create({ url: chrome.runtime.getURL('app.html#/') });
});
