// Minimal promise wrapper around IndexedDB. Everything stays in this browser unless the user exports it.
const DB_NAME = 'd2-armor-planner';
const DB_VERSION = 1;
export const STORES = ['items', 'builds', 'presets', 'kv'] as const;
export type StoreName = (typeof STORES)[number];

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: s === 'kv' ? 'key' : 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    } catch (e) { reject(e); }
  });
  return dbPromise;
}

function tx<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest | void): Promise<T> {
  return open().then((db) => new Promise<T>((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    const r = fn(s);
    t.oncomplete = () => resolve((r ? (r as IDBRequest).result : undefined) as T);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

export const idb = {
  available: async () => { try { await open(); return true; } catch { return false; } },
  all: <T>(store: StoreName) => tx<T[]>(store, 'readonly', (s) => s.getAll()),
  put: <T>(store: StoreName, value: T) => tx<void>(store, 'readwrite', (s) => { s.put(value); }),
  putMany: <T>(store: StoreName, values: T[]) => tx<void>(store, 'readwrite', (s) => { for (const v of values) s.put(v); }),
  del: (store: StoreName, key: string) => tx<void>(store, 'readwrite', (s) => { s.delete(key); }),
  clear: (store: StoreName) => tx<void>(store, 'readwrite', (s) => { s.clear(); }),
};
