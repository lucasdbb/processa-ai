// Content script: roda só em https://web.whatsapp.com/* (manifest). Responde ao
// painel lateral e ao service worker da própria extensão; nada mais.

import * as A from './adapter';
import { Reader } from './reader';
import type { ListReply, StatusReply, TabMsg } from '../shared/protocol';

const reader = new Reader();

function status(): StatusReply {
  const { state, missing } = A.pageState();
  return {
    ok: true,
    state: reader.busy ? 'busy' : state,
    missing,
    adapterVersion: A.ADAPTER_VERSION,
    jobId: reader.jobId,
  };
}

async function list(): Promise<ListReply> {
  if (reader.busy) return { ok: false, state: 'busy', missing: [], chats: [] };
  const st = A.pageState();
  if (st.state !== 'ready') return { ok: false, state: st.state, missing: st.missing, chats: [] };
  try {
    const chats = await reader.listChats();
    return { ok: true, state: 'ready', missing: [], chats };
  } catch (err) {
    if (err instanceof A.InterfaceChanged) return { ok: false, state: 'interface-changed', missing: [err.part], chats: [] };
    return { ok: false, state: 'ready', missing: [], chats: [], error: String((err as Error)?.message || err) };
  }
}

chrome.runtime.onMessage.addListener((msg: TabMsg, sender, sendResponse) => {
  // só páginas da própria extensão (painel, service worker) falam com este script
  const fromExtensionPage = !sender.tab || (sender.url || '').startsWith(chrome.runtime.getURL(''));
  if (sender.id !== chrome.runtime.id || !fromExtensionPage) return false;
  switch (msg?.type) {
    case 'cs-status':
      sendResponse(status());
      return false;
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
    default:
      return false;
  }
});
