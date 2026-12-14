// Beefwala POS – app shell: start-up, navigation by permission, status bar, idle lock.
import * as db from './db.js';
import * as sync from './sync.js';
import { setSession } from './api.js';
import { state, loadLocal, refreshBoot, canAny, bdate } from './state.js';
import { ensureBlocks } from './billno.js';
import { el, addDays, nowIso } from './util.js';
import { toast } from './ui.js';
import { showSetup } from './screens/setup.js';
import { showLogin } from './screens/login.js';
import { showPos } from './screens/pos.js';
import { showBills } from './screens/bills.js';
import { showKitchen } from './screens/kitchen.js';
import { showStock } from './screens/stock.js';
import { showCash } from './screens/cash.js';
import { showReports } from './screens/reports.js';
import { showAdmin } from './screens/admin.js';
import { showDevice } from './screens/device.js';
import { showSync } from './screens/syncscreen.js';

const app = document.getElementById('app');
const IDLE_MS = 10 * 60 * 1000;
let idleTimer;
let current = null;

const SCREENS = [
  { id: 'pos', label: 'বিক্রি', show: showPos, perms: ['SALE_CREATE'] },
  { id: 'bills', label: 'বিল', show: showBills, perms: ['SALE_CREATE', 'REPRINT', 'CANCEL_BEFORE_KOT', 'POST_DISCOUNT'] },
  { id: 'kitchen', label: 'কিচেন', show: showKitchen, perms: ['KITCHEN'] },
  { id: 'stock', label: 'স্টক', show: showStock, perms: ['STOCK_PRODUCE', 'STOCK_TRANSFER', 'STOCK_WASTAGE', 'STOCK_COUNT', 'REPORT_STOCK'] },
  { id: 'cash', label: 'ক্যাশ', show: showCash, perms: ['EXPENSE_CREATE', 'CASH_MOVE', 'CASH_HANDOVER', 'CLOSING_SUBMIT', 'CLOSING_APPROVE'] },
  { id: 'reports', label: 'রিপোর্ট', show: showReports, perms: ['REPORT_SALES', 'REPORT_STOCK', 'REPORT_CASH'] },
  { id: 'admin', label: 'অ্যাডমিন', show: showAdmin, perms: ['ADMIN_BRANCHES', 'ADMIN_USERS', 'ADMIN_SETTINGS', 'MENU_EDIT', 'PRICE_EDIT', 'SYNC_MONITOR', 'AUDIT_VIEW', 'SOLD_OUT'] },
  { id: 'sync', label: 'সিঙ্ক', show: showSync, perms: null },
  { id: 'device', label: 'ডিভাইস', show: showDevice, perms: null },
];

export function go(id) {
  if (!state.user) return lock();
  const s = SCREENS.find((x) => x.id === id && (!x.perms || canAny(...x.perms))) || SCREENS.find((x) => !x.perms || canAny(...x.perms));
  current = s.id;
  renderNav();
  document.onkeydown = null;
  const box = el('div', { class: 'screen', 'data-screen': s.id });
  app.replaceChildren(box);
  s.show(box, { go });
}

export function lock() {
  state.user = null; state.pin = null; setSession(null);
  current = null;
  renderNav();
  renderWho();
  showLogin(app, { onLogin: () => { renderWho(); resetIdle(); afterLogin(); go(firstScreen()); } });
}

function firstScreen() {
  const s = SCREENS.find((x) => x.perms && canAny(...x.perms));
  return s ? s.id : 'device';
}

async function afterLogin() {
  if (navigator.onLine) {
    try { await refreshBoot(); } catch (e) { /* offline or server busy: cached data is used */ }
    topUp();
  }
}

async function topUp() {
  const d = bdate();
  const late = nowIso().slice(11, 13) >= '22';
  try { await ensureBlocks(d, late ? addDays(d, 1) : null); } catch (e) { /* retry on next sync */ }
}

function renderNav() {
  const nav = document.getElementById('nav');
  nav.hidden = !state.user;
  nav.replaceChildren(...SCREENS.filter((s) => !s.perms || canAny(...s.perms)).map((s) =>
    el('button', { class: s.id === current ? 'on' : '', onclick: () => go(s.id) }, s.label)),
  el('button', { title: 'লক', 'aria-label': 'লক', onclick: lock }, '🔒'));
}

function renderWho() {
  const w = document.getElementById('who');
  w.replaceChildren();
  if (!state.boot) return;
  w.append(el('b', {}, state.boot.branch.branchName), state.user ? `${state.user.fullName} · ${state.user.roleName}` : state.boot.device.deviceName);
}

async function renderStatus(s) {
  s = s || await sync.summary();
  document.getElementById('netDot').className = 'dot' + (navigator.onLine ? '' : ' off');
  document.getElementById('netText').textContent = navigator.onLine ? 'অনলাইন' : 'অফলাইন';
  const p = document.getElementById('pendingPill');
  p.hidden = !s.pending; p.textContent = `অপেক্ষমাণ ${s.pending}`;
  const f = document.getElementById('failedPill');
  f.hidden = !s.failed; f.textContent = `ব্যর্থ ${s.failed}`;
}

function resetIdle() {
  clearTimeout(idleTimer);
  if (state.user) idleTimer = setTimeout(() => { toast('নিরাপত্তার জন্য লক হয়েছে'); lock(); }, IDLE_MS);
}

async function boot() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (navigator.storage && navigator.storage.persist) db.meta.set('storagePersisted', await navigator.storage.persist());
  ['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, resetIdle, { passive: true }));
  window.addEventListener('online', () => renderStatus());
  window.addEventListener('offline', () => renderStatus());
  document.getElementById('pendingPill').onclick = () => state.user && go('sync');
  document.getElementById('failedPill').onclick = () => state.user && go('sync');
  sync.onChange(renderStatus);
  renderStatus();
  if (!(await loadLocal())) {
    return showSetup(app, { onDone: async () => { await loadLocal(); await sync.start(topUp); renderWho(); lock(); } });
  }
  renderWho();
  await sync.start(topUp);
  sync.prune().catch(() => {});
  if (navigator.onLine) refreshBoot().then(renderWho).catch(() => {});
  lock();
}

boot();
