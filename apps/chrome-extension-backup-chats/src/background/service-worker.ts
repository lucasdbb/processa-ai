// Service worker: coordena a exportação e entrega o .zip com chrome.downloads
// (camada de saída). Estado do trabalho em chrome.storage.session, para o painel
// lateral mostrar o progresso mesmo depois de fechado e reaberto.

import type { RuntimeMsg, TabMsg } from '../shared/protocol';
import { CHAT_FORMATS, CONTACT_FORMATS, type ExportRequest, type JobSnapshot } from '../shared/types';

const OFFSCREEN_URL = 'offscreen/offscreen.html';
const WA_ORIGIN = 'https://web.whatsapp.com/';
const JOB_KEY = 'job';

let creating: Promise<void> | null = null;

async function ensureOffscreen(): Promise<void> {
  // https://developer.chrome.com/docs/extensions/reference/api/offscreen (exemplo com runtime.getContexts)
  const url = chrome.runtime.getURL(OFFSCREEN_URL);
  const existing = await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT], documentUrls: [url] });
  if (existing.length) return;
  if (!creating) {
    creating = chrome.offscreen.createDocument({
      url: OFFSCREEN_URL,
      reasons: [chrome.offscreen.Reason.BLOBS],
      justification: 'Montar o arquivo .zip da exportação com Blob e URL.createObjectURL, no próprio computador.',
    });
  }
  try {
    await creating;
  } finally {
    creating = null;
  }
}

async function offscreenAlive(): Promise<boolean> {
  const url = chrome.runtime.getURL(OFFSCREEN_URL);
  const found = await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT], documentUrls: [url] }).catch(() => []);
  return found.length > 0;
}

/**
 * Trabalho "em andamento" sem documento offscreen (ele travou ou foi fechado): marca
 * como falho, para a extensão não ficar ocupada para sempre.
 */
async function reapOrphan(job: JobSnapshot | null): Promise<JobSnapshot | null> {
  if (!isActive(job) || (await offscreenAlive())) return job;
  const failed: JobSnapshot = { ...job!, state: 'failed', error: 'offscreen-gone', current: null };
  await saveJob(failed);
  return failed;
}

async function closeOffscreen(): Promise<void> {
  try {
    await chrome.offscreen.closeDocument();
  } catch {
    /* já fechado */
  }
}

async function getJob(): Promise<JobSnapshot | null> {
  const data = await chrome.storage.session.get(JOB_KEY);
  return (data[JOB_KEY] as JobSnapshot) || null;
}

async function saveJob(job: JobSnapshot | null): Promise<void> {
  if (job) await chrome.storage.session.set({ [JOB_KEY]: job });
  else await chrome.storage.session.remove(JOB_KEY);
}

function isActive(job: JobSnapshot | null): boolean {
  return Boolean(job && job.state !== 'done' && job.state !== 'failed');
}

function validRequest(r: ExportRequest): boolean {
  if (!r || !Array.isArray(r.chats) || !r.chats.length || r.chats.length > 5000) return false;
  if (!Array.isArray(r.formats) || !r.formats.length) return false;
  if (r.kind === 'chats') return r.formats.every((f) => (CHAT_FORMATS as readonly string[]).includes(f));
  if (r.kind === 'contacts') return r.formats.every((f) => (CONTACT_FORMATS as readonly string[]).includes(f));
  return false;
}

async function startJob(tabId: number, request: ExportRequest): Promise<{ ok: boolean; error?: string; jobId?: string }> {
  if (isActive(await reapOrphan(await getJob()))) return { ok: false, error: 'busy' };
  if (!validRequest(request)) return { ok: false, error: 'invalid' };
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab || !tab.url || !tab.url.startsWith(WA_ORIGIN)) return { ok: false, error: 'no-tab' };

  const jobId = crypto.randomUUID();
  await ensureOffscreen();
  const init = await chrome.runtime.sendMessage({ type: 'off-init', jobId, tabId, request } satisfies RuntimeMsg).catch(() => null);
  if (!init || !init.ok) return { ok: false, error: 'offscreen' };
  const now = Date.now();
  await saveJob({
    id: jobId, kind: request.kind, tabId, state: 'starting', startedAt: now, updatedAt: now, total: request.chats.length,
    current: null, endReason: null, interfaceChanged: '', error: '', output: null,
    chats: request.chats.map((c, index) => ({ index, title: c.title, status: 'pending', messages: 0, mediaSaved: 0, mediaMissing: 0, contacts: 0, reason: '' })),
  });
  const run = await chrome.tabs.sendMessage(tabId, { type: 'cs-run', jobId, request } satisfies TabMsg).catch(() => null);
  if (!run || !run.ok) {
    // não começou: descarta sem gerar .zip
    await chrome.runtime.sendMessage({ type: 'off-discard', jobId } satisfies RuntimeMsg).catch(() => {});
    await saveJob(null);
    await closeOffscreen();
    return { ok: false, error: 'content-script' };
  }
  return { ok: true, jobId };
}

async function cancelJob(): Promise<void> {
  const job = await getJob();
  if (!isActive(job)) return;
  await chrome.tabs.sendMessage(job!.tabId, { type: 'cs-cancel', jobId: job!.id } satisfies TabMsg).catch(() => null);
  // se o content script não responder (aba travada), o offscreen fecha sozinho
  setTimeout(async () => {
    const still = await reapOrphan(await getJob());
    if (still && still.id === job!.id && isActive(still)) {
      chrome.runtime.sendMessage({ type: 'off-abort', jobId: job!.id, reason: 'cancelled', detail: '' } satisfies RuntimeMsg).catch(() => {});
    }
  }, 15000);
}

async function deliver(msg: Extract<RuntimeMsg, { type: 'job-output' }>): Promise<void> {
  const job: JobSnapshot = { ...msg.snapshot, output: { filename: msg.filename, bytes: msg.bytes, downloadId: null, state: 'saving', error: '' } };
  await saveJob(job);
  try {
    // https://developer.chrome.com/docs/extensions/reference/api/downloads#method-download
    const downloadId = await chrome.downloads.download({ url: msg.url, filename: msg.filename, conflictAction: 'uniquify', saveAs: false });
    job.output = { ...job.output!, downloadId };
  } catch (err) {
    job.output = { ...job.output!, state: 'failed', error: String((err as Error)?.message || err) };
  }
  await saveJob(job);
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
});
chrome.runtime.onStartup.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
});

chrome.runtime.onMessage.addListener((msg: RuntimeMsg, sender, sendResponse) => {
  // só páginas da própria extensão (painel lateral e documento offscreen)
  // (o endereço é o que separa uma página da extensão de um content script, que tem o endereço do site)
  const own = sender.id === chrome.runtime.id && (sender.url || '').startsWith(chrome.runtime.getURL(''));
  if (!own) return false;
  switch (msg?.type) {
    case 'start-job':
      startJob(msg.tabId, msg.request).then(sendResponse, (err) => sendResponse({ ok: false, error: String(err) }));
      return true;
    case 'cancel-job':
      cancelJob().then(() => sendResponse({ ok: true }));
      return true;
    case 'clear-job':
      getJob().then(reapOrphan).then(async (job) => {
        if (!isActive(job)) await saveJob(null);
        sendResponse({ ok: true });
      });
      return true;
    case 'show-download':
      getJob().then((job) => {
        if (job?.output?.downloadId != null) chrome.downloads.show(job.output.downloadId);
        sendResponse({ ok: true });
      });
      return true;
    case 'job-snapshot':
      getJob().then(async (job) => {
        if (job && job.id === msg.snapshot.id && isActive(job)) await saveJob({ ...msg.snapshot, output: job.output });
        sendResponse({ ok: true });
      });
      return true;
    case 'job-output':
      deliver(msg).then(() => sendResponse({ ok: true }));
      return true;
    case 'job-empty':
      getJob().then(async (job) => {
        if (job && job.id === msg.jobId) {
          await saveJob({ ...msg.snapshot, state: 'done', empty: true, output: null });
          await closeOffscreen();
        }
        sendResponse({ ok: true });
      });
      return true;
    case 'job-failed':
      getJob().then(async (job) => {
        if (job && job.id === msg.jobId) {
          await saveJob({ ...(msg.snapshot || job), state: 'failed', error: msg.error });
          // só fecha o offscreen se ele for deste trabalho
          await closeOffscreen();
        }
        sendResponse({ ok: true });
      });
      return true;
    default:
      return false;
  }
});

// A aba do WhatsApp fechou no meio: o offscreen entrega o que já foi lido.
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const job = await getJob();
  if (job && job.tabId === tabId && isActive(job)) {
    chrome.runtime.sendMessage({ type: 'off-abort', jobId: job.id, reason: 'tab-closed', detail: '' } satisfies RuntimeMsg).catch(() => {});
  }
});

chrome.downloads.onChanged.addListener(async (delta) => {
  const job = await getJob();
  if (!job || !job.output || job.output.downloadId !== delta.id) return;
  if (delta.state?.current === 'complete') {
    job.output = { ...job.output, state: 'saved' };
  } else if (delta.state?.current === 'interrupted') {
    job.output = { ...job.output, state: 'failed', error: delta.error?.current || 'interrupted' };
  } else {
    return;
  }
  await saveJob(job);
  await chrome.runtime.sendMessage({ type: 'off-revoke', jobId: job.id } satisfies RuntimeMsg).catch(() => {});
  await closeOffscreen();
});
