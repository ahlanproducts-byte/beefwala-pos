// Kitchen screen: today's KOTs, refreshed every 5 seconds while online. Tap to move a ticket along.
import { online, bdate } from '../state.js';
import { printKot } from '../print/printers.js';
import { el, timeText } from '../util.js';
import { toast, errText, onlineOnly } from '../ui.js';
import { orderTypeBn } from './pos.js';

const FLOW = { NEW: 'PREPARING', PREPARING: 'READY', READY: 'SERVED' };
const BN = { NEW: 'নতুন', PREPARING: 'তৈরি হচ্ছে', READY: 'রেডি', SERVED: 'পরিবেশিত', CANCELLED: 'বাতিল' };

export function showKitchen(box) {
  if (onlineOnly(box)) return;
  const cols = el('div', { class: 'kds' });
  const showServed = el('input', { type: 'checkbox' });
  box.append(el('div', { class: 'wrap wide' }, el('div', { class: 'toolbar' }, el('h2', {}, 'কিচেন'),
    el('label', { class: 'inline' }, showServed, ' পরিবেশিতগুলোও দেখাও')), cols));
  let timer;
  const load = async () => {
    if (!box.isConnected) { clearInterval(timer); return; }
    try {
      const { kots } = await online('kitchenList', { businessDate: bdate() });
      const groups = ['NEW', 'PREPARING', 'READY'].concat(showServed.checked ? ['SERVED'] : []);
      cols.replaceChildren(...groups.map((g) => el('section', { class: 'kcol' }, el('h3', {}, `${BN[g]} (${kots.filter((k) => k.status === g).length})`),
        kots.filter((k) => k.status === g).map((k) => el('div', { class: 'kot' + (k.kot_type === 'CANCEL' ? ' cancel' : '') },
          el('div', { class: 'kh' }, el('b', {}, `KOT ${k.kot_no}`), el('span', {}, `বিল ${k.bill_no}`), el('span', {}, timeText(k.sent_at).slice(11))),
          el('div', { class: 'hint' }, orderTypeBn(k.order_type), k.table_no ? ` · টেবিল ${k.table_no}` : '', k.kot_type === 'CANCEL' ? ' · বাতিল' : ''),
          el('ul', {}, k.items.map((i) => el('li', {}, el('b', {}, `${i.qty} × `), i.name, i.note ? el('div', { class: 'hint' }, '➜ ' + i.note) : null))),
          el('div', { class: 'row-btns' },
            FLOW[g] ? el('button', { class: 'btn small', onclick: () => setStatus(k, FLOW[g]) }, BN[FLOW[g]]) : null,
            el('button', { class: 'btn secondary small', onclick: () => printKot({ kotNo: k.kot_no, billLabel: k.bill_no, orderTypeBn: orderTypeBn(k.order_type),
              tableNo: k.table_no, createdAt: k.sent_at, cancel: k.kot_type === 'CANCEL', items: k.items }).catch((e) => toast(errText(e), true)) }, 'প্রিন্ট')))))));
    } catch (e) { cols.replaceChildren(el('div', { class: 'err' }, errText(e))); }
  };
  const setStatus = async (k, s) => { try { await online('setKotStatus', { kotId: k.kot_id, status: s }); load(); } catch (e) { toast(errText(e), true); } };
  showServed.addEventListener('change', load);
  load();
  timer = setInterval(load, 5000);
}
