// Banco local (IndexedDB) das capturas. Funciona no service worker e nas páginas da
// extensão. Nada sai do computador.
//
//   batches    lotes (captura avulsa ou do site)
//   items      páginas de cada lote (índice por lote)
//   parts      imagens PNG de cada página: chave [itemId, revisão, parte]
//              (revisão 0 = captura original; mais = editada)
//   thumbs     miniaturas JPEG para a grade de revisão
//   discovery  resultado da busca de subpáginas de cada lote

import type { Batch, CaptureItem, DiscoveryResult } from './types';

const DB_NAME = 'print-inteiro';
const DB_VERSION = 1;
const MAX = Number.MAX_SAFE_INTEGER;

export interface PartRecord {
  itemId: string;
  rev: number;
  index: number;
  blob: Blob;
  w: number;
  h: number;
}

export interface DiscoveryRecord {
  batchId: string;
  at: number;
  depth: number;
  subdomains: boolean;
  canFetch: boolean;
  result: DiscoveryResult;
}

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('batches')) db.createObjectStore('batches', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('items')) db.createObjectStore('items', { keyPath: 'id' }).createIndex('batchId', 'batchId');
      if (!db.objectStoreNames.contains('parts')) db.createObjectStore('parts', { keyPath: ['itemId', 'rev', 'index'] });
      if (!db.objectStoreNames.contains('thumbs')) db.createObjectStore('thumbs', { keyPath: 'itemId' });
      if (!db.objectStoreNames.contains('discovery')) db.createObjectStore('discovery', { keyPath: 'batchId' });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('db-erro'));
    };
    req.onblocked = () => {
      dbPromise = null;
      reject(new Error('db-bloqueado'));
    };
  });
  return dbPromise;
}

/** Roda `fn` numa transação e resolve quando ela termina (com o valor que `fn` deixou). */
async function run<T>(stores: string[], mode: IDBTransactionMode, fn: (tx: IDBTransaction, done: (v: T) => void) => void): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    let value: T;
    tx.oncomplete = () => resolve(value);
    tx.onerror = () => reject(tx.error ?? new Error('db-transacao'));
    tx.onabort = () => reject(tx.error ?? new Error('db-abortada'));
    fn(tx, (v) => {
      value = v;
    });
  });
}

const partRange = (itemId: string, rev?: number) =>
  rev === undefined ? IDBKeyRange.bound([itemId, 0, 0], [itemId, MAX, MAX]) : IDBKeyRange.bound([itemId, rev, 0], [itemId, rev, MAX]);

// ------------------------------------------------------------------ lotes

export function putBatch(b: Batch): Promise<void> {
  return run(['batches'], 'readwrite', (tx) => void tx.objectStore('batches').put(b));
}

export function getBatch(id: string): Promise<Batch | undefined> {
  return run<Batch | undefined>(['batches'], 'readonly', (tx, done) => {
    const r = tx.objectStore('batches').get(id);
    r.onsuccess = () => done(r.result as Batch | undefined);
  });
}

export function listBatches(): Promise<Batch[]> {
  return run<Batch[]>(['batches'], 'readonly', (tx, done) => {
    const r = tx.objectStore('batches').getAll();
    r.onsuccess = () => done((r.result as Batch[]).sort((a, b) => b.createdAt - a.createdAt));
  });
}

/** Apaga o lote com as páginas, imagens, miniaturas e a busca de subpáginas. */
export function deleteBatch(id: string): Promise<void> {
  return run(['batches', 'items', 'parts', 'thumbs', 'discovery'], 'readwrite', (tx) => {
    tx.objectStore('batches').delete(id);
    tx.objectStore('discovery').delete(id);
    const r = tx.objectStore('items').index('batchId').getAllKeys(id);
    r.onsuccess = () => {
      for (const key of r.result as string[]) {
        tx.objectStore('items').delete(key);
        tx.objectStore('parts').delete(partRange(key));
        tx.objectStore('thumbs').delete(key);
      }
    };
  });
}

// ------------------------------------------------------------------ páginas

export function putItems(items: CaptureItem[]): Promise<void> {
  return run(['items'], 'readwrite', (tx) => {
    const s = tx.objectStore('items');
    for (const it of items) s.put(it);
  });
}

export const putItem = (it: CaptureItem) => putItems([it]);

export function getItem(id: string): Promise<CaptureItem | undefined> {
  return run<CaptureItem | undefined>(['items'], 'readonly', (tx, done) => {
    const r = tx.objectStore('items').get(id);
    r.onsuccess = () => done(r.result as CaptureItem | undefined);
  });
}

/** Páginas do lote, na ordem do lote. */
export function getItems(batchId: string): Promise<CaptureItem[]> {
  return run<CaptureItem[]>(['items'], 'readonly', (tx, done) => {
    const r = tx.objectStore('items').index('batchId').getAll(batchId);
    r.onsuccess = () => done((r.result as CaptureItem[]).sort((a, b) => a.n - b.n));
  });
}

/** Apaga a página com as imagens e a miniatura. */
export function deleteItem(id: string): Promise<void> {
  return run(['items', 'parts', 'thumbs'], 'readwrite', (tx) => {
    tx.objectStore('items').delete(id);
    tx.objectStore('parts').delete(partRange(id));
    tx.objectStore('thumbs').delete(id);
  });
}

// ------------------------------------------------------------------ imagens

export function putPart(p: PartRecord): Promise<void> {
  return run(['parts'], 'readwrite', (tx) => void tx.objectStore('parts').put(p));
}

export function getPart(itemId: string, rev: number, index: number): Promise<PartRecord | undefined> {
  return run<PartRecord | undefined>(['parts'], 'readonly', (tx, done) => {
    const r = tx.objectStore('parts').get([itemId, rev, index]);
    r.onsuccess = () => done(r.result as PartRecord | undefined);
  });
}

/** Apaga as imagens de uma revisão (ou de todas). */
export function deleteParts(itemId: string, rev?: number): Promise<void> {
  return run(['parts'], 'readwrite', (tx) => void tx.objectStore('parts').delete(partRange(itemId, rev)));
}

/** Revisões guardadas de uma página (sem ler as imagens). */
export function partRevisions(itemId: string): Promise<number[]> {
  return run<number[]>(['parts'], 'readonly', (tx, done) => {
    const r = tx.objectStore('parts').getAllKeys(partRange(itemId));
    r.onsuccess = () => done([...new Set((r.result as Array<[string, number, number]>).map((k) => k[1]))].sort((a, b) => a - b));
  });
}

export function putThumb(itemId: string, blob: Blob): Promise<void> {
  return run(['thumbs'], 'readwrite', (tx) => void tx.objectStore('thumbs').put({ itemId, blob }));
}

export function getThumb(itemId: string): Promise<Blob | undefined> {
  return run<Blob | undefined>(['thumbs'], 'readonly', (tx, done) => {
    const r = tx.objectStore('thumbs').get(itemId);
    r.onsuccess = () => done((r.result as { blob: Blob } | undefined)?.blob);
  });
}

// ------------------------------------------------------------------ busca de subpáginas

export function putDiscovery(d: DiscoveryRecord): Promise<void> {
  return run(['discovery'], 'readwrite', (tx) => void tx.objectStore('discovery').put(d));
}

export function getDiscovery(batchId: string): Promise<DiscoveryRecord | undefined> {
  return run<DiscoveryRecord | undefined>(['discovery'], 'readonly', (tx, done) => {
    const r = tx.objectStore('discovery').get(batchId);
    r.onsuccess = () => done(r.result as DiscoveryRecord | undefined);
  });
}
