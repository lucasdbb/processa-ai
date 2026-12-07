// Content script: roda só em https://web.whatsapp.com/* (manifest). Responde ao
// painel lateral e ao service worker da própria extensão; nada mais.

import * as A from './adapter';
import * as S from './store';
import { Reader } from './reader';
import type { AppState, ListReply, StatusReply, TabMsg } from '../shared/protocol';

const reader = new Reader();

/** Os dados internos respondem? (rápido: não espera o WhatsApp terminar de carregar) */
async function storeUsable(waitMs: number): Promise<boolean> {
  const hello = await S.ready(waitMs).catch(() => null);
  return Boolean(hello && hello.store);
}

async function status(): Promise<StatusReply> {
  const { state, missing } = A.pageState();
  let st: AppState = reader.busy ? 'busy' : state;
  // a tela mudou, mas os dados internos estão aí: dá para exportar
  if (st === 'interface-changed' && (await storeUsable(1500))) st = 'ready';
  return { ok: true, state: st, missing: st === 'ready' ? [] : missing, adapterVersion: A.ADAPTER_VERSION, jobId: reader.jobId };
}

// Uma listagem por vez: o painel pode pedir de novo (ao reabrir) enquanto a anterior
// ainda rola a lista da tela; duas rolagens juntas se atrapalhariam.
let listing: Promise<ListReply> | null = null;

function list(): Promise<ListReply> {
  if (!listing) listing = listOnce().finally(() => { listing = null; });
  return listing;
}

async function listOnce(): Promise<ListReply> {
  if (reader.busy) return { ok: false, state: 'busy', missing: [], chats: [] };
  const st = A.pageState();
  const usable = st.state === 'ready' || (st.state === 'interface-changed' && (await storeUsable(3000)));
  if (!usable) return { ok: false, state: st.state, missing: st.missing, chats: [] };
  try {
    const { chats, source } = await reader.listChats();
    return { ok: true, state: 'ready', missing: [], chats, source };
  } catch (err) {
    if (err instanceof A.InterfaceChanged) return { ok: false, state: 'interface-changed', missing: [err.part], chats: [] };
    return { ok: false, state: 'ready', missing: [], chats: [], error: String((err as Error)?.message || err) };
  }
}

/**
 * Diagnóstico para quando algo falhar: só estrutura, contagens e sim/não. Nenhum nome,
 * número ou texto de mensagem.
 */
async function diagnose(): Promise<Record<string, unknown>> {
  const main = A.q('main');
  const units = A.units();
  const ids = units.map((u) => (u.node ? u.node.getAttribute('data-id') || '' : '')).filter(Boolean);
  const listRoot = A.q('chatList');
  let store: unknown = null;
  try {
    store = await S.call<Record<string, unknown>>({ type: 'diag' }, 5000);
  } catch (err) {
    store = { error: err instanceof S.StoreError ? err.code : 'erro' };
  }
  return {
    adapterVersion: A.ADAPTER_VERSION,
    bridgeAttribute: S.bridgeVersion() || null,
    page: A.pageState(),
    lang: document.documentElement.lang || null,
    screen: {
      chatList: Boolean(listRoot),
      chatListRows: {
        row: listRoot ? listRoot.querySelectorAll('[role="row"]').length : 0,
        listitem: listRoot ? listRoot.querySelectorAll('[role="listitem"]').length : 0,
        titledSpans: listRoot ? listRoot.querySelectorAll('span[title]').length : 0,
      },
      rowsRead: A.readRows().length,
      unreadRows: A.readRows().filter((r) => r.unread).length,
      main: Boolean(main),
      messageRows: main ? main.querySelectorAll('[role="row"]').length : 0,
      dataId: ids.length,
      dataIdFormat: ids.length ? (/^(true|false)_/.test(ids[0]) ? 'antigo' : 'so-id') : null,
      prePlainText: main ? main.querySelectorAll('[data-pre-plain-text]').length : 0,
      application: main ? main.querySelectorAll('[role="application"]').length : 0,
      scroller: Boolean(A.messageScroller()),
      selectorsUsed: { ...A.hits },
    },
    store,
  };
}

chrome.runtime.onMessage.addListener((msg: TabMsg, sender, sendResponse) => {
  // só páginas da própria extensão (painel, service worker) falam com este script
  const fromExtensionPage = !sender.tab || (sender.url || '').startsWith(chrome.runtime.getURL(''));
  if (sender.id !== chrome.runtime.id || !fromExtensionPage) return false;
  switch (msg?.type) {
    case 'cs-status':
      status().then(sendResponse);
      return true;
    case 'cs-list-chats':
      list().then(sendResponse);
      return true;
    case 'cs-run':
      if (reader.busy) {
        sendResponse({ ok: false, error: 'busy' });
        return false;
      }
      reader.run(msg.jobId, msg.request).catch(() => {});
      sendResponse({ ok: true });
      return false;
    case 'cs-cancel':
      reader.cancel(msg.jobId);
      sendResponse({ ok: true });
      return false;
    case 'cs-diag':
      diagnose().then(sendResponse, (err) => sendResponse({ error: String((err as Error)?.message || err) }));
      return true;
    default:
      return false;
  }
});
