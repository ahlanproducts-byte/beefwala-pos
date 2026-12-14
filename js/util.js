// Shared helpers: ids, Dhaka dates, money, hashing, DOM.

export const APP_VERSION = '1.0.0';

/** UUID v7: time-ordered, so records sort by creation time. */
export function uuidv7() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  const ts = BigInt(Date.now());
  for (let i = 0; i < 6; i++) b[i] = Number((ts >> BigInt(8 * (5 - i))) & 0xffn);
  b[6] = (b[6] & 0x0f) | 0x70;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const DHAKA_MS = 6 * 3600 * 1000; // Asia/Dhaka is UTC+06:00 all year

export const dhakaDate = (d = new Date()) => new Date(d.getTime() + DHAKA_MS).toISOString().slice(0, 10);
export const nowIso = (d = new Date()) => new Date(d.getTime() + DHAKA_MS).toISOString().slice(0, 19) + '+06:00';
export function addDays(iso, n) { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

/** Business date with cut-off (e.g. "04:00": before 4 am still counts as yesterday). Default 00:00. */
export function businessDate(cutoff = '00:00', d = new Date()) {
  const iso = nowIso(d);
  const date = iso.slice(0, 10);
  return cutoff && cutoff !== '00:00' && iso.slice(11, 16) < cutoff ? addDays(date, -1) : date;
}

export function timeText(iso) {
  if (!iso) return '';
  const [d, t] = String(iso).slice(0, 16).split('T');
  const [y, m, day] = d.split('-');
  if (!t) return `${day}-${m}-${y}`;
  let [hh, mm] = t.split(':').map(Number);
  const ap = hh >= 12 ? 'PM' : 'AM';
  hh = hh % 12 || 12;
  return `${day}-${m}-${y} ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${ap}`;
}

const fmt = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
export const taka = (n) => (Number(n) < 0 ? '-৳' : '৳') + fmt.format(Math.abs(Math.round(Number(n || 0) * 100) / 100));
export const qtyText = (n) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 }).format(Number(n || 0));
export const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Same slow hash as the server's slowHash_ (1000 × SHA-256), used to check PINs offline. */
export async function slowHash(secret, salt) {
  let h = salt + ':' + secret;
  for (let i = 0; i < 1000; i++) h = await sha256Hex(h);
  return h;
}

export function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k === 'value') e.value = v ?? '';
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return e;
}

export const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
