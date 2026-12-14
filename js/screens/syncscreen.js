// What this device has saved and whether the server has it. Failed records can be retried.
import * as sync from '../sync.js';
import * as db from '../db.js';
import { el, taka, timeText } from '../util.js';
import { table, toast } from '../ui.js';

const TYPE_BN = { SALE: 'বিল', CANCEL: 'বাতিল', ADJUST: 'পরে ডিসকাউন্ট', STOCK_DOC: 'স্টক এন্ট্রি', EXPENSE: 'খরচ', CASH_MOVE: 'ক্যাশ এন্ট্রি' };

export async function showSync(box) {
  const onlyOpen = el('input', { type: 'checkbox', checked: true });
  const out = el('div');
  box.append(el('div', { class: 'wrap' }, el('div', { class: 'toolbar' }, el('h2', {}, 'সিঙ্ক'),
    el('button', { class: 'btn', onclick: async () => { if (!navigator.onLine) return toast('ইন্টারনেট নেই', true); await sync.kick(); draw(); toast('সিঙ্ক চেষ্টা হয়েছে'); } }, 'এখন সিঙ্ক করুন'),
    el('label', { class: 'inline' }, onlyOpen, ' শুধু বাকিগুলো')), out));
  const draw = async () => {
    const all = (await db.all('records')).sort((a, b) => (a.uuid < b.uuid ? 1 : -1));
    const rows = onlyOpen.checked ? all.filter((r) => r.syncStatus !== sync.S.SYNCED) : all.slice(0, 300);
    const label = (r) => (r.type === 'SALE' ? r.data.billLabel : r.type === 'EXPENSE' ? r.data.description : r.type === 'CANCEL' || r.type === 'ADJUST' ? 'বিল সংক্রান্ত' : '');
    out.replaceChildren(el('p', { class: 'hint' }, 'সার্ভার নিশ্চিত না করা পর্যন্ত কোনো রেকর্ড মুছে যায় না। "রিভিউ দরকার" হলে হেড অফিসকে জানান।'),
      table([{ key: 't', label: 'কখন', render: (r) => timeText(r.createdAt) }, { key: 'type', label: 'ধরন', render: (r) => TYPE_BN[r.type] || r.type },
        { key: 'l', label: 'বিবরণ', render: label }, { key: 'a', label: 'টাকা', render: (r) => (r.data.net != null ? taka(r.data.net) : r.data.amount != null ? taka(r.data.amount) : '') },
        { key: 's', label: 'অবস্থা', render: (r) => el('span', { class: 'chip ' + r.syncStatus }, sync.STATUS_BN[r.syncStatus]) },
        { key: 'e', label: 'সমস্যা', render: (r) => r.lastError || '' }],
        rows, { empty: onlyOpen.checked ? 'সব সিঙ্ক হয়ে গেছে ✓' : 'কিছু নেই',
          actions: (r) => (r.syncStatus === sync.S.FAILED || r.syncStatus === sync.S.CONFLICT ? [el('button', { class: 'btn small', onclick: async () => { await sync.retry(r.uuid); draw(); } }, 'আবার চেষ্টা')] : []) }));
  };
  onlyOpen.addEventListener('change', draw);
  sync.onChange(() => { if (box.isConnected) draw(); });
  draw();
}
