// Server calls. text/plain avoids a CORS preflight (Apps Script cannot answer one).
import { meta } from './db.js';

export class ApiError extends Error { constructor(code, message) { super(message); this.code = code; } }

let session = null; // { token, userId } for the person using the app now (memory only)
export const setSession = (s) => { session = s; };
export const getSession = () => session;

export async function call(action, payload = {}, { timeoutMs = 30000, auth = 'auto' } = {}) {
  const apiUrl = await meta.get('apiUrl');
  if (!apiUrl) throw new ApiError('NO_API_URL', 'সার্ভারের ঠিকানা দেওয়া নেই');
  if (!navigator.onLine) throw new ApiError('NETWORK', 'ইন্টারনেট নেই');
  const device = await meta.get('device');
  const body = { action, payload };
  if (device) { body.deviceId = device.deviceId; body.deviceToken = device.deviceToken; }
  if (auth !== 'device' && session && session.token) body.sessionToken = session.token;
  if (auth === 'session' && !body.sessionToken) throw new ApiError('NO_SESSION', 'আবার লগইন করুন');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(apiUrl, { method: 'POST', body: JSON.stringify(body), redirect: 'follow', signal: ctrl.signal,
      headers: { 'Content-Type': 'text/plain;charset=utf-8' } });
  } catch (e) {
    throw new ApiError('NETWORK', 'সার্ভারে যুক্ত হওয়া গেল না');
  } finally { clearTimeout(timer); }
  let json;
  try { json = await res.json(); } catch (e) { throw new ApiError('BAD_RESPONSE', 'সার্ভারের উত্তর পড়া গেল না'); }
  if (!json.ok) throw new ApiError(json.error.code, json.error.message);
  return json.data;
}

export const isTransient = (e) => ['NETWORK', 'BUSY', 'BAD_RESPONSE', 'SERVER_ERROR'].includes(e && e.code);
