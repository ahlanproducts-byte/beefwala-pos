// Outbox sync. Sales, cancellations, discounts, expenses, cash and stock entries are saved locally
// first, then sent oldest-first in batches of 50. A record leaves "pending" only when the server
// confirms it (ACCEPTED or DUPLICATE). Nothing is ever dropped silently.
import * as db from './db.js';
import { call, isTransient } from './api.js';
import { APP_VERSION } from './util.js';

export const S = { PENDING: 'PENDING_SYNC', SYNCING: 'SYNCING', SYNCED: 'SYNCED', FAILED: 'SYNC_FAILED', CONFLICT: 'CONFLICT' };
export const STATUS_BN = { PENDING_SYNC: 'সিঙ্কের অপেক্ষায়', SYNCING: 'সিঙ্ক হচ্ছে', SYNCED: 'সিঙ্ক হয়েছে', SYNC_FAILED: 'সিঙ্ক ব্যর্থ', CONFLICT: 'রিভিউ দরকার' };
const BATCH = 50;
const BACKOFF = [30e3, 120e3, 600e3];
const listeners = new Set();
let timer;
let afterSync = null;

export const onChange = (fn) => listeners.add(fn);
const emit = async () => { const s = await summary(); listeners.forEach((fn) => fn(s)); };

/** Saves a record to the outbox. This is the moment it is safe. */
export async function save(type, data, businessDate) {
  const rec = { uuid: data.uuid, type, syncStatus: S.PENDING, attempts: 0, businessDate, createdAt: data.createdAt, data };
  delete rec.data.uuid;
  await db.put('records', rec);
  emit();
  kick();
  return rec;
}

export async function summary() {
  const n = async (st) => (await db.all('records', 'syncStatus', st)).length;
  return { pending: (await n(S.PENDING)) + (await n(S.SYNCING)), failed: (await n(S.FAILED)) + (await n(S.CONFLICT)),
           online: navigator.onLine, lastSyncAt: await db.meta.get('lastSyncAt') };
}

export async function start(onAfterSync) {
  afterSync = onAfterSync;
  for (const r of await db.all('records', 'syncStatus', S.SYNCING)) { r.syncStatus = S.PENDING; await db.put('records', r); }
  window.addEventListener('online', () => kick());
  window.addEventListener('offline', () => emit());
  clearInterval(timer);
  timer = setInterval(() => kick(), 20000);
  emit();
  kick();
}

export function kick() {
  if (!navigator.onLine) { emit(); return Promise.resolve(); }
  const run = () => syncOnce().catch((e) => console.warn('sync', e)).finally(emit);
  return navigator.locks ? navigator.locks.request('bw-sync', { ifAvailable: true }, (l) => (l ? run() : null)) : run();
}

async function syncOnce() {
  for (let round = 0; round < 40; round++) {
    const now = Date.now();
    const due = (await db.all('records', 'syncStatus', S.PENDING))
      .filter((r) => !r.nextRetryAt || r.nextRetryAt <= now)
      .sort((a, b) => (a.uuid < b.uuid ? -1 : 1)).slice(0, BATCH);
    if (!due.length) break;
    for (const r of due) { r.syncStatus = S.SYNCING; await db.put('records', r); }
    await emit();
    let results;
    try {
      results = (await call('pushRecords', { appVersion: APP_VERSION,
        records: due.map((r) => ({ uuid: r.uuid, type: r.type, createdAt: r.createdAt, data: r.data })) }, { auth: 'device', timeoutMs: 90000 })).results;
    } catch (e) {
      for (const r of due) {
        r.attempts = (r.attempts || 0) + 1;
        r.lastError = `${e.code}: ${e.message}`;
        if (isTransient(e)) { r.syncStatus = S.PENDING; r.nextRetryAt = Date.now() + BACKOFF[Math.min(r.attempts - 1, 2)]; }
        else r.syncStatus = S.FAILED;
        await db.put('records', r);
      }
      return;
    }
    const by = Object.fromEntries(results.map((x) => [x.uuid, x]));
    let progressed = false;
    for (const r of due) {
      const x = by[r.uuid];
      r.attempts = (r.attempts || 0) + 1;
      if (x && (x.result === 'ACCEPTED' || x.result === 'DUPLICATE')) {
        r.syncStatus = S.SYNCED; r.syncedAt = new Date().toISOString(); r.lastError = ''; progressed = true;
      } else if (x && x.result === 'RETRY') {
        r.syncStatus = S.PENDING; r.lastError = x.message; r.nextRetryAt = Date.now() + BACKOFF[Math.min(r.attempts - 1, 2)];
      } else if (x && x.result === 'REJECTED') {
        r.syncStatus = /bill number/i.test(x.message || '') ? S.CONFLICT : S.FAILED; r.lastError = x.message;
      } else r.syncStatus = S.PENDING;
      await db.put('records', r);
    }
    await db.meta.set('lastSyncAt', new Date().toISOString());
    if (!progressed) break;
  }
  if (afterSync) { try { await afterSync(); } catch (e) { /* next round */ } }
}

export async function retry(uuid) {
  const r = await db.get('records', uuid);
  if (!r) return;
  r.syncStatus = S.PENDING; r.nextRetryAt = 0;
  await db.put('records', r);
  return kick();
}

/** Records of a type for a business date (this device), newest first. */
export async function list(type, businessDate) {
  return (await db.all('records', 'type', type)).filter((r) => !businessDate || r.businessDate === businessDate)
    .sort((a, b) => (a.uuid < b.uuid ? 1 : -1));
}

/** Remove synced records older than 30 days to keep the device fast. Pending ones are never removed. */
export async function prune() {
  const cutoff = Date.now() - 30 * 864e5;
  for (const r of await db.all('records', 'syncStatus', S.SYNCED)) {
    if (r.syncedAt && Date.parse(r.syncedAt) < cutoff) await db.del('records', r.uuid);
  }
}
