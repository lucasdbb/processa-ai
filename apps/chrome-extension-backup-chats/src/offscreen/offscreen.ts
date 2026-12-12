// Documento offscreen: recebe pela porta o que o content script leu e monta o .zip
// (camada de exportação). No fim cria a URL do Blob e pede ao service worker que
// salve o arquivo com chrome.downloads. Documentos offscreen só têm chrome.runtime.
// https://developer.chrome.com/docs/extensions/reference/api/offscreen

import { ExportJob } from '../export/job';
import { PORT_PREFIX, type CsToOff, type RuntimeMsg } from '../shared/protocol';
import type { EndReason } from '../shared/types';

let job: ExportJob | null = null;
let tabId = -1;
let port: chrome.runtime.Port | null = null;
let finishing = false;
let currentUrl = '';
let snapshotTimer: ReturnType<typeof setTimeout> | null = null;

function sendSnapshot(): void {
  snapshotTimer = null;
  if (!job || finishing) return;
  chrome.runtime.sendMessage({ type: 'job-snapshot', snapshot: job.snapshot() } satisfies RuntimeMsg).catch(() => {});
}

function scheduleSnapshot(): void {
  if (!snapshotTimer) snapshotTimer = setTimeout(sendSnapshot, 350);
}

async function finish(reason?: EndReason, detail = ''): Promise<void> {
  if (!job || finishing || job.isFinished) return;
  finishing = true;
  const current = job;
  try {
    const result = await current.finalize(reason, detail);
    if (result.empty) {
      // nada foi exportado: sem .zip vazio; o painel mostra os motivos de cada conversa
      await chrome.runtime.sendMessage({ type: 'job-empty', jobId: current.id, snapshot: result.snapshot } satisfies RuntimeMsg);
      return;
    }
    currentUrl = URL.createObjectURL(result.blob);
    await chrome.runtime.sendMessage({
      type: 'job-output', jobId: current.id, url: currentUrl, filename: result.filename, bytes: result.blob.size, snapshot: result.snapshot,
    } satisfies RuntimeMsg);
  } catch (err) {
    await chrome.runtime.sendMessage({
      type: 'job-failed', jobId: current.id, error: String((err as Error)?.message || err), snapshot: current.snapshot(),
    } satisfies RuntimeMsg).catch(() => {});
  } finally {
    try {
      port?.disconnect();
    } catch {
      /* porta já fechada */
    }
    port = null;
  }
}

chrome.runtime.onMessage.addListener((msg: RuntimeMsg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !(sender.url || '').startsWith(chrome.runtime.getURL(''))) return false;
  switch (msg?.type) {
    case 'off-init':
      if (job && !job.isFinished) {
        sendResponse({ ok: false, error: 'busy' });
        return false;
      }
      if (currentUrl) URL.revokeObjectURL(currentUrl);
      currentUrl = '';
      finishing = false;
      tabId = msg.tabId;
      job = new ExportJob(msg.request, { id: msg.jobId, tabId: msg.tabId, onChange: scheduleSnapshot });
      sendResponse({ ok: true });
      return false;
    case 'off-abort':
      if (job && job.id === msg.jobId) {
        try {
          port?.postMessage({ t: 'abort' });
        } catch {
          /* aba fechada */
        }
        finish(msg.reason, msg.detail);
      }
      sendResponse({ ok: true });
      return false;
    case 'off-discard':
      // a exportação nem começou: descarta sem gerar .zip
      if (job && job.id === msg.jobId && !finishing) {
        job = null;
        try {
          port?.disconnect();
        } catch {
          /* porta já fechada */
        }
        port = null;
      }
      sendResponse({ ok: true });
      return false;
    case 'off-revoke':
      if (job && job.id === msg.jobId && currentUrl) {
        URL.revokeObjectURL(currentUrl);
        currentUrl = '';
      }
      sendResponse({ ok: true });
      return false;
    default:
      return false;
  }
});

chrome.runtime.onConnect.addListener((p) => {
  if (!p.name.startsWith(PORT_PREFIX)) return;
  const id = p.name.slice(PORT_PREFIX.length);
  // só o content script da aba deste trabalho
  if (!job || job.id !== id || job.isFinished || !p.sender?.tab || p.sender.tab.id !== tabId) {
    p.disconnect();
    return;
  }
  port = p;
  p.onMessage.addListener((msg: CsToOff) => {
    if (!job || job.id !== id) return;
    let reply = null;
    try {
      reply = job.handle(msg);
    } catch {
      // mensagem fora do esperado: ignora sem derrubar a exportação
    }
    if (reply) p.postMessage(reply);
    if (msg.t === 'end') finish();
  });
  p.onDisconnect.addListener(() => {
    if (port === p) port = null;
    // a aba fechou (ou recarregou) antes do fim: entrega o que já foi lido
    if (job && job.id === id && !job.isFinished && !finishing) finish('tab-closed');
  });
});
