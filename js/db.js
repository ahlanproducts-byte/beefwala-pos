// IndexedDB: everything is written here before the screen says "saved".
// Stores: meta (settings, device, session), boot (server master data), records (outbox + history),
// blocks (bill-number blocks), holds (held orders).

const DB_NAME = 'beefwala-pos';
const DB_VERSION = 2;
let dbp;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      const names = [...db.objectStoreNames];
      if (!names.includes('meta')) db.createObjectStore('meta');
      if (!names.includes('records')) {
        const r = db.createObjectStore('records', { keyPath: 'uuid' });
        r.createIndex('syncStatus', 'syncStatus');
        r.createIndex('type', 'type');
        r.createIndex('businessDate', 'businessDate');
      }
      if (!names.includes('blocks')) db.createObjectStore('blocks', { keyPath: 'blockId' }).createIndex('businessDate', 'businessDate');
      if (!names.includes('holds')) db.createObjectStore('holds', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const done = (tx) => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('aborted')); });

export async function get(store, key) { return reqP((await open()).transaction(store).objectStore(store).get(key)); }
export async function put(store, value, key) {
  const tx = (await open()).transaction(store, 'readwrite');
  tx.objectStore(store).put(value, key);
  return done(tx);
}
export async function del(store, key) {
  const tx = (await open()).transaction(store, 'readwrite');
  tx.objectStore(store).delete(key);
  return done(tx);
}
export async function all(store, index, query) {
  const os = (await open()).transaction(store).objectStore(store);
  return reqP(index ? os.index(index).getAll(query) : os.getAll());
}

/** One read-write transaction; fn may only await IndexedDB requests (via the req helper). */
export async function atomic(names, fn) {
  const tx = (await open()).transaction(names, 'readwrite');
  const stores = Object.fromEntries(names.map((n) => [n, tx.objectStore(n)]));
  let result;
  const run = Promise.resolve(fn(stores, reqP)).then((r) => { result = r; }, (e) => { try { tx.abort(); } catch (x) { /* already done */ } throw e; });
  await Promise.all([run, done(tx)]);
  return result;
}

export const meta = { get: (k) => get('meta', k), set: (k, v) => put('meta', v, k), del: (k) => del('meta', k) };
