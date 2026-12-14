// App state: the device's master data (from the server, cached for offline), the person logged in,
// and permission checks. The server re-checks every permission; these checks only shape the screens.
import * as db from './db.js';
import { call, setSession, getSession } from './api.js';
import { businessDate, slowHash, APP_VERSION } from './util.js';

export const state = { boot: null, user: null, pin: null, device: null };

export async function loadLocal() {
  state.device = await db.meta.get('device');
  state.boot = await db.meta.get('boot');
  return !!(state.device && state.boot);
}

export async function refreshBoot() {
  const boot = await call('bootstrap', { appVersion: APP_VERSION }, { auth: 'device' });
  await db.meta.set('boot', boot);
  await db.meta.set('bootAt', new Date().toISOString());
  state.boot = boot;
  if (state.user) state.user = boot.users.find((u) => u.userId === state.user.userId) || state.user;
  return boot;
}

export const setting = (k) => (state.boot && state.boot.settings ? state.boot.settings[k] : undefined);
export const bdate = () => businessDate(setting('business_day.cutoff') || '00:00');
export const perm = (code, user = state.user) => (user && user.perms ? user.perms[code] : null);
export const can = (code, user = state.user) => !!perm(code, user);
export const canAny = (...codes) => codes.some((c) => can(c));
/** Allowed without someone else's approval. */
export const canAlone = (code, user = state.user) => { const p = perm(code, user); return !!p && !p.needsApproval; };

export function withinLimit(code, pct, amount, user = state.user) {
  const p = perm(code, user);
  if (!p || p.needsApproval) return false;
  if (p.limitPct != null && pct > p.limitPct + 0.001) return false;
  if (p.limitAmount != null && amount > p.limitAmount + 0.001) return false;
  return true;
}

/** People on this device who could approve: have the permission (and limit) without needing approval. */
export function approvers(code, pct, amount) {
  return (state.boot.users || []).filter((u) => u.userId !== (state.user && state.user.userId) &&
    (pct === undefined ? canAlone(code, u) : withinLimit(code, pct, amount, u)) && u.pinHash);
}

export async function checkPin(user, pin) {
  if (!user || !user.pinHash) return false;
  return (await slowHash(String(pin), user.pinSalt)) === user.pinHash;
}

/** A session token for online-only screens. Uses the PIN kept in memory for this unlock. */
export async function ensureSession() {
  const s = getSession();
  if (s && s.userId === state.user.userId && s.expiresAt > Date.now()) return s.token;
  if (!state.pin) throw Object.assign(new Error('আবার লগইন করুন'), { code: 'NO_SESSION' });
  const r = await call('pinLogin', { userId: state.user.userId, pin: state.pin }, { auth: 'device' });
  setSession({ token: r.sessionToken, userId: state.user.userId, expiresAt: Date.now() + 10 * 3600 * 1000 });
  return r.sessionToken;
}

/** Call an online-only action as the logged-in person. */
export async function online(action, payload) {
  await ensureSession();
  try {
    return await call(action, payload, { auth: 'session' });
  } catch (e) {
    if (e.code === 'SESSION_EXPIRED') { setSession(null); await ensureSession(); return call(action, payload, { auth: 'session' }); }
    throw e;
  }
}

export const products = () => (state.boot ? state.boot.products : []);
export const productById = (id) => products().find((p) => p.productId === id);
export const methods = () => (state.boot ? state.boot.paymentMethods : []);
export const methodById = (id) => methods().find((m) => m.methodId === id);
export const cashMethodId = () => (methods().find((m) => m.isCash) || {}).methodId;
export const userName = (id) => ((state.boot.users || []).find((u) => u.userId === id) || {}).fullName || id;
export const branchName = (id) => ((state.boot.branches || []).find((b) => b.branchId === id) || {}).branchName || id;
export const myLocations = () => {
  const u = state.user;
  return (state.boot.locations || []).filter((l) => u.branchIds === 'ALL' || (l.branchId ? u.branchIds.includes(l.branchId) : u.branchIds.includes(l.locationId)));
};
