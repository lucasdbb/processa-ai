// Cliente da ponte com os dados internos do WhatsApp Web (src/page/bridge.ts).
//
// O content script vive num mundo isolado e não enxerga o JavaScript da página. A
// ponte (mundo MAIN) avisa que está pronta com o atributo data-backup-chats-bridge;
// então este cliente manda uma porta de um MessageChannel e conversa só por ela.
// Se a ponte não aparecer ou não achar os dados, a extensão usa a leitura da tela.

import { BRIDGE_IN, BRIDGE_OUT, BRIDGE_VERSION, type BridgeRequest, type StoreHello } from '../shared/store-types';

export class StoreError extends Error {
  constructor(public code: string) {
    super(`store:${code}`);
  }
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

let port: MessagePort | null = null;
let seq = 0;
const pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
let lastHello: StoreHello | null = null;

export const bridgeVersion = () => document.documentElement.getAttribute('data-backup-chats-bridge') || '';

async function connect(waitMs: number): Promise<MessagePort | null> {
  if (port) return port;
  const end = Date.now() + waitMs;
  while (bridgeVersion() !== BRIDGE_VERSION && Date.now() < end) await sleep(100);
  if (bridgeVersion() !== BRIDGE_VERSION) return null;
  const channel = new MessageChannel();
  channel.port1.onmessage = (event: MessageEvent) => {
    const data = event.data;
    if (!data || data.source !== BRIDGE_OUT || typeof data.reqId !== 'string') return;
    const p = pending.get(data.reqId);
    if (!p) return;
    pending.delete(data.reqId);
    clearTimeout(p.timer);
    if (data.ok) p.resolve(data.result);
    else p.reject(new StoreError(String(data.error || 'erro').slice(0, 120)));
  };
  window.postMessage({ source: BRIDGE_IN, type: 'connect' }, location.origin, [channel.port2]);
  port = channel.port1;
  return port;
}

/** Um pedido à ponte. Lança StoreError se a ponte não existir, falhar ou demorar demais. */
export async function call<T>(req: BridgeRequest, timeoutMs = 30000): Promise<T> {
  const p = await connect(3000);
  if (!p) throw new StoreError('sem-ponte');
  const reqId = `${Date.now().toString(36)}-${++seq}`;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(reqId);
      reject(new StoreError(`sem-resposta:${req.type}`));
    }, timeoutMs);
    pending.set(reqId, { resolve: resolve as (v: unknown) => void, reject, timer });
    p.postMessage({ source: BRIDGE_IN, reqId, req });
  });
}

/**
 * Os dados internos estão prontos? O WhatsApp monta a lista de conversas aos poucos
 * depois de abrir: tenta por até `waitMs`.
 */
export async function ready(waitMs = 8000): Promise<StoreHello | null> {
  const start = Date.now();
  const end = start + waitMs;
  for (;;) {
    try {
      const hello = await call<StoreHello>({ type: 'hello' }, 4000);
      lastHello = hello;
      if (hello.store) return hello;
      // sem o carregador de módulos do WhatsApp na página: não adianta esperar muito
      if (!hello.modules.require && Date.now() - start > 1500) return null;
    } catch (err) {
      if (err instanceof StoreError && err.code === 'sem-ponte') return null;
    }
    if (Date.now() > end) return lastHello && lastHello.store ? lastHello : null;
    await sleep(500);
  }
}

export const helloSeen = () => lastHello;
