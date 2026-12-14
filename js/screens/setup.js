// First run on a new device: server address → manager/admin login → choose branch → register.
import * as db from '../db.js';
import { call, setSession } from '../api.js';
import { refreshBoot, state } from '../state.js';
import { ensureBlocks } from '../billno.js';
import { el, businessDate, APP_VERSION } from '../util.js';
import { field, toast, errText } from '../ui.js';
import { API_URL } from '../config.js';

export async function showSetup(app, { onDone }) {
  const err = el('div', { class: 'err' });
  const card = el('div', { class: 'card' });
  app.replaceChildren(el('div', { class: 'narrow' }, card));
  const savedUrl = (await db.meta.get('apiUrl')) || (API_URL.startsWith('http') ? API_URL : '');

  // Step 1: server
  const url = el('input', { value: savedUrl, placeholder: 'https://script.google.com/macros/s/…/exec' });
  const step1 = async (e) => {
    e.preventDefault(); err.textContent = '';
    try {
      await db.meta.set('apiUrl', url.value.trim());
      await call('ping');
      step2();
    } catch (x) { err.textContent = 'সার্ভারে যুক্ত হওয়া গেল না: ' + errText(x); }
  };
  card.replaceChildren(el('h2', {}, 'নতুন ডিভাইস সেটআপ'),
    el('p', { class: 'hint' }, 'প্রথমবার ইন্টারনেট লাগবে। এরপর ইন্টারনেট ছাড়াও বিল করা যাবে।'),
    el('form', { onsubmit: step1 }, field('সার্ভারের ঠিকানা (Apps Script URL)', url), el('button', { class: 'btn wide' }, 'পরের ধাপ')), err);
  if (savedUrl && navigator.onLine) url.focus();

  // Step 2: someone allowed to register devices logs in
  function step2() {
    const name = el('input', { autocomplete: 'username', placeholder: 'admin' });
    const pass = el('input', { type: 'password', autocomplete: 'current-password' });
    const go = async (e) => {
      e.preventDefault(); err.textContent = '';
      try {
        const r = await call('loginPassword', { loginName: name.value, password: pass.value });
        setSession({ token: r.sessionToken, userId: r.user.userId, expiresAt: Date.now() + 10 * 3600e3 });
        const mb = await call('myBranches', {}, { auth: 'session' });
        if (!mb.canRegister) throw new Error('এই ইউজার ডিভাইস যোগ করতে পারেন না। ম্যানেজার বা অ্যাডমিন লাগবে।');
        step3(mb.branches);
      } catch (x) { err.textContent = errText(x); }
    };
    card.replaceChildren(el('h2', {}, 'ম্যানেজার/অ্যাডমিন লগইন'),
      el('form', { onsubmit: go }, field('লগইন নাম', name), field('পাসওয়ার্ড', pass), el('button', { class: 'btn wide' }, 'লগইন')), err);
    name.focus();
  }

  // Step 3: branch and device name
  function step3(branches) {
    const br = el('select', {}, branches.map((b) => el('option', { value: b.branchId }, `${b.branchName} (${b.branchCode})`)));
    const dname = el('input', { placeholder: 'যেমন: 40 Feet কাউন্টার PC' });
    const dtype = el('select', {}, [['DESKTOP', 'Windows/ডেস্কটপ'], ['ANDROID', 'Android ফোন/ট্যাব'], ['KDS', 'কিচেন স্ক্রিন']].map(([v, t]) => el('option', { value: v }, t)));
    const go = async (e) => {
      e.preventDefault(); err.textContent = '';
      if (!dname.value.trim()) { err.textContent = 'ডিভাইসের নাম দিন'; return; }
      try {
        const r = await call('registerDevice', { branchId: br.value, deviceName: dname.value.trim(), deviceType: dtype.value, appVersion: APP_VERSION }, { auth: 'session' });
        await db.meta.set('device', { deviceId: r.deviceId, deviceToken: r.deviceToken, deviceNo: r.deviceNo, branchId: r.branchId, deviceName: dname.value.trim() });
        state.device = await db.meta.get('device');
        const boot = await refreshBoot();
        await ensureBlocks(businessDate(boot.settings['business_day.cutoff']));
        setSession(null);
        toast('ডিভাইস যুক্ত হয়েছে');
        onDone();
      } catch (x) { err.textContent = errText(x); }
    };
    card.replaceChildren(el('h2', {}, 'ডিভাইসের তথ্য'),
      el('form', { onsubmit: go }, field('শাখা', br), field('ডিভাইসের নাম', dname), field('ধরন', dtype), el('button', { class: 'btn wide' }, 'ডিভাইস যুক্ত করুন')), err);
  }
}
