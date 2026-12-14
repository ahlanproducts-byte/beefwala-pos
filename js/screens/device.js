// This device: printers, data refresh, PIN change, device facts.
import * as db from '../db.js';
import * as sync from '../sync.js';
import { state, bdate, refreshBoot, online } from '../state.js';
import { remaining, ensureBlocks } from '../billno.js';
import { getSettings, saveSettings, MODES, KOT_MODES, connectSerial, connectBle, printSale, printKot } from '../print/printers.js';
import { el, nowIso, timeText, APP_VERSION } from '../util.js';
import { toast, field, errText, select, confirmBox, modal } from '../ui.js';
import { receiptHeader } from './pos.js';

export async function showDevice(box) {
  const st = await getSettings();
  const mode = select(MODES.map((m) => [m.id, m.label]), st.mode);
  const kot = select(KOT_MODES.map((m) => [m.id, m.label]), st.kotMode);
  const widthIn = el('input', { type: 'number', min: 30, max: 80, step: 1, value: st.widthMm, placeholder: 'স্বয়ংক্রিয় (৮০ মিমি রোলে ৬৪, ৫৮ মিমিতে ৪৬)', id: 'widthMm' });
  const leftIn = el('input', { type: 'number', min: 0, max: 20, step: 1, value: st.leftMm, placeholder: '০', id: 'leftMm' });
  const save = async () => { await saveSettings({ mode: mode.value, kotMode: kot.value, header: st.header, widthMm: widthIn.value, leftMm: leftIn.value }); toast('সেভ হয়েছে'); };
  const connect = async (which) => {
    await save();
    const m = which === 'kot' && kot.value !== 'same' ? kot.value : mode.value;
    try {
      if (m === 'serial') { await connectSerial(); toast('COM পোর্ট যুক্ত হয়েছে'); }
      else if (m === 'ble') { const n = await connectBle(); toast(`${n || 'প্রিন্টার'} যুক্ত হয়েছে`); }
      else toast('এই পদ্ধতিতে আলাদা করে যুক্ত করতে হয় না');
    } catch (e) { toast(errText(e), true, 7000); }
  };
  const sample = () => ({ branchName: state.boot.branch.branchName, billLabel: `${state.boot.branch.branchCode}-TEST`, orderTypeBn: 'টেস্ট',
    cashierName: state.user.fullName, createdAt: nowIso(), gross: 500, net: 500, items: [{ name: 'কালাভুনা', qty: 1, unitPrice: 280, lineTotal: 280 },
      { name: 'পায়া', qty: 1, unitPrice: 220, lineTotal: 220 }], payments: [{ methodBn: 'ক্যাশ', amount: 500, tendered: 500, change: 0 }] });
  const testPrint = async () => { await save(); printSale(sample(), { header: receiptHeader() }).catch((e) => toast(errText(e), true, 7000)); };
  const testKot = async () => { await save(); printKot({ kotNo: '0-000', billLabel: 'TEST', orderTypeBn: 'টেস্ট', createdAt: nowIso(), items: [{ name: 'কালাভুনা', qty: 2, note: 'ঝাল কম' }] }).catch((e) => toast(errText(e), true, 7000)); };

  const facts = el('div', { class: 'facts' });
  const fact = (k, v) => el('div', { class: 'fact' }, el('div', { class: 'k' }, k), el('div', { class: 'v' }, v));
  const fill = async () => {
    const s = await sync.summary();
    facts.replaceChildren(fact('শাখা', state.boot.branch.branchName), fact('ডিভাইস', `${state.boot.device.deviceName} (${state.boot.device.deviceId}, নং ${state.boot.device.deviceNo})`),
      fact('ব্যবসার তারিখ', bdate()), fact('আজ বাকি বিল নম্বর', await remaining(bdate())),
      fact('অফলাইন অ্যাপ', navigator.serviceWorker && navigator.serviceWorker.controller ? 'চালু' : 'চালু হয়নি — একবার রিফ্রেশ করুন'),
      fact('স্থায়ী স্টোরেজ', (await db.meta.get('storagePersisted')) ? 'হ্যাঁ' : 'না — অ্যাপটা ইনস্টল করুন'),
      fact('শেষ সিঙ্ক', s.lastSyncAt ? timeText(nowIso(new Date(s.lastSyncAt))) : '—'),
      fact('মেনু/দাম হালনাগাদ', timeText(nowIso(new Date((await db.meta.get('bootAt')) || 0)))), fact('অ্যাপ ভার্সন', APP_VERSION));
  };
  fill();

  box.append(el('div', { class: 'wrap' }, facts, el('div', { class: 'grid2' },
    el('div', { class: 'card' }, el('h3', {}, 'প্রিন্টার (এই ডিভাইস)'),
      field('রিসিট', mode, 'Rongta ৫৮ মিমি: Windows-এ "ব্লুটুথ COM পোর্ট", Android-এ "RawBT অ্যাপ"। HP Laser 1008w: "A4"।'),
      field('KOT (কিচেন টিকেট)', kot),
      field('রিসিটের প্রস্থ (মিমি) — ব্রাউজার প্রিন্টে', widthIn, 'ডানে লেখা কেটে গেলে কমান (যেমন ৬০), ফাঁকা থাকলে বাড়ান'),
      field('বাম দিকে ফাঁকা (মিমি)', leftIn, 'বাম দিকে কাটলে ২–৪ দিন'),
      el('div', { class: 'row-btns' }, el('button', { class: 'btn', onclick: save }, 'সেভ'), el('button', { class: 'btn secondary', onclick: () => connect('receipt') }, 'রিসিট প্রিন্টার যুক্ত করুন'),
        el('button', { class: 'btn secondary', onclick: () => connect('kot') }, 'KOT প্রিন্টার যুক্ত করুন')),
      el('div', { class: 'row-btns' }, el('button', { class: 'btn secondary', onclick: testPrint }, 'টেস্ট রিসিট'), el('button', { class: 'btn secondary', onclick: testKot }, 'টেস্ট KOT'))),
    el('div', { class: 'card' }, el('h3', {}, 'ডেটা ও অ্যাকাউন্ট'),
      el('button', { class: 'btn wide', onclick: async () => {
        try { await refreshBoot(); await ensureBlocks(bdate()); toast('মেনু, দাম, ইউজার ও বিল নম্বর হালনাগাদ হয়েছে'); fill(); } catch (e) { toast(errText(e), true); }
      } }, 'সার্ভার থেকে হালনাগাদ করুন'),
      el('button', { class: 'btn secondary wide', onclick: changePin }, 'আমার পিন বদলান'),
      el('button', { class: 'btn danger wide', onclick: resetDevice }, 'এই ডিভাইস রিসেট করুন')))));
}

function changePin() {
  if (!navigator.onLine) return toast('পিন বদলাতে ইন্টারনেট লাগবে', true);
  modal('পিন বদলান', (close) => {
    const p1 = el('input', { type: 'password', inputmode: 'numeric', maxlength: 6 });
    const p2 = el('input', { type: 'password', inputmode: 'numeric', maxlength: 6 });
    return el('form', { onsubmit: async (e) => {
      e.preventDefault();
      if (!/^\d{4,6}$/.test(p1.value) || p1.value !== p2.value) return toast('৪–৬ সংখ্যার একই পিন দুবার দিন', true);
      try { await online('changePin', { newPin: p1.value }); state.pin = p1.value; await refreshBoot(); close(); toast('পিন বদলেছে'); } catch (x) { toast(errText(x), true); }
    } }, field('নতুন পিন', p1), field('আবার', p2), el('button', { class: 'btn wide' }, 'সেভ'));
  });
}

async function resetDevice() {
  const s = await sync.summary();
  if (s.pending || s.failed) return toast(`আগে ${s.pending + s.failed}টা রেকর্ড সিঙ্ক করুন; না হলে সেগুলো হারিয়ে যাবে`, true, 7000);
  if (!(await confirmBox('ডিভাইসটা আবার নতুন করে সেটআপ করতে হবে। নিশ্চিত?', 'রিসেট'))) return;
  indexedDB.deleteDatabase('beefwala-pos');
  location.reload();
}
