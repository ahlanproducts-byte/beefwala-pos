// Bills of the day: reprint, cancel (by stage, with refund) and discount after billing.
// Cancellations and discounts are saved offline like sales and linked to the original bill.
import * as sync from '../sync.js';
import { state, bdate, can, canAlone, withinLimit, online, methods, cashMethodId, methodById, userName } from '../state.js';
import { printSale, printKot } from '../print/printers.js';
import { el, taka, uuidv7, nowIso, timeText, round2 } from '../util.js';
import { toast, modal, approval, field, table, errText } from '../ui.js';
import { receiptHeader, orderTypeBn } from './pos.js';

const STATUS_BN = { COMPLETED: 'সম্পন্ন', CANCELLED: 'বাতিল', PART_CANCELLED: 'আংশিক বাতিল' };

/** Converts a server bill into the shape the printer and screens use. */
function fromServer(s) {
  return { saleId: s.sale_id, branchName: s.branch_name_snapshot, billNo: s.bill_no, billLabel: `${s.branch_code}-${s.bill_no}`,
    businessDate: s.business_date, cashierName: s.cashier_name_snapshot, orderType: s.order_type, orderTypeBn: orderTypeBn(s.order_type),
    tableNo: s.table_no, customer: { name: s.customer_name, phone: s.customer_phone, address: s.customer_address },
    items: s.items.map((i) => ({ saleItemId: i.sale_item_id, name: i.product_name_snapshot, qty: Number(i.qty), unitPrice: Number(i.unit_price),
      lineDiscount: Number(i.line_discount), lineTotal: Number(i.line_total), cancelledQty: Number(i.cancelled_qty || 0) })),
    gross: Number(s.gross_amount), itemDiscount: Number(s.item_discount), billDiscount: Number(s.bill_discount),
    deliveryCharge: Number(s.delivery_charge), vatAmount: Number(s.vat_amount), vatRate: Number(s.vat_rate), vatMode: s.vat_mode,
    rounding: Number(s.rounding), net: Number(s.net_payable), paid: Number(s.paid_amount), due: Number(s.due_amount),
    payments: s.payments.filter((p) => p.payment_type === 'PAYMENT').map((p) => ({ methodId: p.method_id, methodBn: (methodById(p.method_id) || {}).name || p.method_id,
      amount: Number(p.amount), tendered: p.tendered === '' ? undefined : Number(p.tendered), change: Number(p.change_given), reference: p.reference })),
    refunded: -s.payments.filter((p) => p.payment_type === 'REFUND').reduce((n, p) => n + Number(p.amount), 0),
    status: s.status, adjusted: Number(s.adjusted_amount), cancelledAmount: Number(s.cancelled_amount), createdAt: s.created_on_device_at,
    source: 'server' };
}

export async function showBills(box) {
  let date = bdate();
  const dateIn = el('input', { type: 'date', value: date });
  const list = el('div');
  box.append(el('div', { class: 'wrap' }, el('div', { class: 'toolbar' }, el('h2', {}, 'বিল'), dateIn,
    el('button', { class: 'btn secondary', onclick: () => load() }, 'রিফ্রেশ')), list));
  dateIn.addEventListener('change', () => { date = dateIn.value; load(); });

  async function load() {
    const local = await sync.list('SALE', date);
    const cancels = await sync.list('CANCEL');
    const adjusts = await sync.list('ADJUST');
    const bills = new Map();
    local.forEach((r) => {
      const d = { ...r.data, source: 'local', syncStatus: r.syncStatus, lastError: r.lastError };
      const myC = cancels.filter((c) => c.data.saleId === d.saleId);
      const myA = adjusts.filter((a) => a.data.saleId === d.saleId);
      d.items = d.items.map((i) => ({ ...i, cancelledQty: myC.filter((c) => !c.data.saleItemId || c.data.saleItemId === i.saleItemId)
        .reduce((n, c) => n + (c.data.saleItemId ? Number(c.data.qty) : Number(i.qty)), 0) }));
      d.refunded = myC.concat(myA).reduce((n, x) => n + Number(x.data.refundAmount || 0), 0);
      d.adjusted = myA.reduce((n, a) => n + Number(a.data.amount), 0);
      d.status = myC.some((c) => !c.data.saleItemId) || d.items.every((i) => i.cancelledQty >= i.qty) ? 'CANCELLED'
        : (myC.length ? 'PART_CANCELLED' : 'COMPLETED');
      bills.set(d.saleId, d);
    });
    if (navigator.onLine && (can('REPRINT') || can('REPORT_SALES'))) {
      try {
        const r = await online('listBills', { businessDate: date });
        r.bills.forEach((s) => { if (!bills.has(s.sale_id)) bills.set(s.sale_id, fromServer(s)); else bills.get(s.sale_id).status = s.status; });
      } catch (e) { toast('সার্ভারের বিল আনা যায়নি: ' + errText(e), true); }
    }
    const rows = [...bills.values()].sort((a, b) => b.billNo - a.billNo);
    list.replaceChildren(table([
      { key: 'billLabel', label: 'বিল' }, { key: 't', label: 'সময়', render: (r) => timeText(r.createdAt).slice(11) },
      { key: 'orderTypeBn', label: 'ধরন' }, { key: 'cashierName', label: 'ক্যাশিয়ার' },
      { key: 'net', label: 'টাকা', money: true }, { key: 'status', label: 'অবস্থা', render: (r) => STATUS_BN[r.status] || r.status },
      { key: 'sync', label: 'সিঙ্ক', render: (r) => r.source === 'server' ? 'অন্য ডিভাইস' : el('span', { class: 'chip ' + r.syncStatus, title: r.lastError || '' }, sync.STATUS_BN[r.syncStatus]) },
    ], rows, { empty: 'এই তারিখে কোনো বিল নেই', onRow: details,
      actions: (r) => [el('button', { class: 'btn secondary small', onclick: (e) => { e.stopPropagation(); reprint(r); } }, 'রিপ্রিন্ট')] }));
  }

  async function reprint(r) {
    if (!can('REPRINT')) return toast('রিপ্রিন্টের অনুমতি নেই', true);
    try { await printSale(r, { reprint: true, header: receiptHeader() }); } catch (e) { toast(errText(e), true); }
  }

  function details(r) {
    modal(`বিল ${r.billLabel}`, (close) => [
      el('p', {}, `${timeText(r.createdAt)} · ${r.orderTypeBn}${r.tableNo ? ' · টেবিল ' + r.tableNo : ''} · ${r.cashierName}`),
      r.customer && (r.customer.name || r.customer.phone) ? el('p', {}, '👤 ', [r.customer.name, r.customer.phone, r.customer.address].filter(Boolean).join(' · ')) : null,
      table([{ key: 'name', label: 'আইটেম' }, { key: 'qty', label: 'পরিমাণ' }, { key: 'cancelledQty', label: 'বাতিল' }, { key: 'lineTotal', label: 'টাকা', money: true }], r.items),
      el('p', { class: 'grand' }, `সর্বমোট ${taka(r.net)}`, r.adjusted ? ` · পরে ছাড় ${taka(r.adjusted)}` : '', r.refunded ? ` · ফেরত ${taka(r.refunded)}` : ''),
      el('div', { class: 'row-btns' },
        el('button', { class: 'btn secondary', onclick: () => { close(); reprint(r); } }, 'রিপ্রিন্ট'),
        r.status !== 'CANCELLED' && (can('CANCEL_BEFORE_KOT') || can('CANCEL_AFTER_KOT')) ? el('button', { class: 'btn danger', onclick: () => { close(); cancel(r); } }, 'বাতিল') : null,
        r.status !== 'CANCELLED' && can('POST_DISCOUNT') ? el('button', { class: 'btn', onclick: () => { close(); postDiscount(r); } }, 'পরে ডিসকাউন্ট') : null),
    ], { wide: true });
  }

  async function cancel(r) {
    const live = r.items.filter((i) => i.qty - (i.cancelledQty || 0) > 0);
    const form = await modal(`বিল ${r.billLabel} বাতিল`, (close) => {
      const scope = el('select', {}, el('option', { value: '' }, 'পুরো বিল'), live.map((i) => el('option', { value: i.saleItemId }, `শুধু: ${i.name} (${i.qty - (i.cancelledQty || 0)})`)));
      const qty = el('input', { type: 'number', min: 1, value: 1 });
      const stage = el('select', {}, el('option', { value: 'BEFORE_KOT' }, 'না – খাবার এখনও তৈরি হয়নি'), el('option', { value: 'AFTER_KOT' }, 'হ্যাঁ – খাবার তৈরি/পরিবেশন হয়েছে'));
      const treat = el('select', {}, el('option', { value: 'WASTAGE' }, 'নষ্ট (wastage)'), el('option', { value: 'RECOVERABLE' }, 'আবার বিক্রি করা যাবে'));
      const reason = el('input', { placeholder: 'কারণ লিখুন', id: 'cancelReason' });
      const remainingPaid = round2((r.paid ?? r.net) - (r.refunded || 0));
      const refund = el('input', { type: 'number', min: 0, value: remainingPaid });
      const method = el('select', {}, methods().map((m) => el('option', { value: m.methodId, selected: m.methodId === cashMethodId() }, m.name)));
      const qtyField = field('কয়টা', qty);
      const treatField = field('খাবার', treat);
      const sync2 = () => {
        qtyField.hidden = !scope.value;
        treatField.hidden = stage.value !== 'AFTER_KOT';
        const item = live.find((i) => i.saleItemId === scope.value);
        if (item) { qty.max = item.qty - (item.cancelledQty || 0); refund.value = Math.min(remainingPaid, round2(item.lineTotal / item.qty * Number(qty.value || 0))); }
        else refund.value = remainingPaid;
      };
      [scope, stage, qty].forEach((x) => x.addEventListener('change', sync2));
      sync2();
      return el('form', { onsubmit: (e) => {
        e.preventDefault();
        if (!reason.value.trim()) return toast('কারণ লিখুন', true);
        close({ saleItemId: scope.value, qty: Number(qty.value), stage: stage.value, stockTreatment: treat.value,
          reason: reason.value.trim(), refundAmount: Math.max(0, Math.min(remainingPaid, Number(refund.value) || 0)), refundMethodId: method.value });
      } }, field('কী বাতিল', scope), qtyField, field('খাবার কি তৈরি হয়ে গেছে?', stage), treatField, field('কারণ', reason),
        field('কাস্টমারকে ফেরত (৳)', refund), field('ফেরতের মাধ্যম', method), el('button', { class: 'btn danger wide' }, 'বাতিল করুন'));
    });
    if (!form) return;
    const permCode = form.stage === 'BEFORE_KOT' ? 'CANCEL_BEFORE_KOT' : 'CANCEL_AFTER_KOT';
    if (!can(permCode)) return toast('এই বাতিলের অনুমতি নেই', true);
    let approvedBy = '';
    if (!canAlone(permCode)) { approvedBy = await approval('বাতিল অনুমোদন', permCode); if (!approvedBy) return; }
    const uuid = uuidv7();
    const data = { uuid, cancellationId: uuid, saleId: r.saleId, saleItemId: form.saleItemId || '', qty: form.saleItemId ? form.qty : '',
      stage: form.stage, stockTreatment: form.stockTreatment, reason: form.reason, refundAmount: form.refundAmount,
      refundMethodId: form.refundAmount > 0 ? form.refundMethodId : '', userId: state.user.userId, approvedBy,
      businessDate: bdate(), createdAt: nowIso() };
    await sync.save('CANCEL', data, data.businessDate);
    toast('বাতিল সেভ হয়েছে' + (form.refundAmount ? ` · ফেরত ${taka(form.refundAmount)}` : ''));
    const items = form.saleItemId ? r.items.filter((i) => i.saleItemId === form.saleItemId).map((i) => ({ name: i.name, qty: form.qty }))
      : r.items.map((i) => ({ name: i.name, qty: i.qty - (i.cancelledQty || 0) })).filter((i) => i.qty > 0);
    printKot({ cancel: true, kotNo: 'X', billLabel: r.billLabel, orderTypeBn: r.orderTypeBn, tableNo: r.tableNo, createdAt: data.createdAt, items, note: form.reason }).catch(() => {});
    load();
  }

  async function postDiscount(r) {
    const form = await modal(`বিল ${r.billLabel} – পরে ডিসকাউন্ট`, (close) => {
      const amt = el('input', { type: 'number', min: 1, id: 'adjAmount' });
      const reason = el('input', { placeholder: 'যেমন: নিয়মিত কাস্টমার', id: 'adjReason' });
      const method = el('select', {}, methods().map((m) => el('option', { value: m.methodId, selected: m.methodId === cashMethodId() }, m.name)));
      return el('form', { onsubmit: (e) => {
        e.preventDefault();
        const a = Number(amt.value);
        if (!(a > 0) || !reason.value.trim()) return toast('টাকা ও কারণ দিন', true);
        close({ amount: round2(a), reason: reason.value.trim(), refundMethodId: method.value });
      } }, el('p', { class: 'hint' }, 'আসল বিল বদলাবে না; আলাদা ডিসকাউন্ট রেকর্ড হবে এবং টাকা ফেরত যাবে।'),
        field('ডিসকাউন্ট (৳)', amt), field('কারণ', reason), field('ফেরতের মাধ্যম', method), el('button', { class: 'btn wide' }, 'সেভ'));
    });
    if (!form) return;
    const prior = Number(r.itemDiscount || 0) + Number(r.billDiscount || 0);
    const pct = r.gross ? (prior + form.amount) / r.gross * 100 : 100;
    let approvedBy = '';
    if (!withinLimit('POST_DISCOUNT', pct, form.amount)) { approvedBy = await approval('ডিসকাউন্ট অনুমোদন', 'POST_DISCOUNT', pct, form.amount); if (!approvedBy) return; }
    const uuid = uuidv7();
    const remainingPaid = round2((r.paid ?? r.net) - (r.refunded || 0));
    await sync.save('ADJUST', { uuid, adjustmentId: uuid, saleId: r.saleId, amount: form.amount, reason: form.reason,
      refundMethodId: remainingPaid > 0 ? form.refundMethodId : '', userId: state.user.userId, approvedBy, businessDate: bdate(), createdAt: nowIso() }, bdate());
    toast(`ডিসকাউন্ট ${taka(form.amount)} সেভ হয়েছে` + (approvedBy ? ` · অনুমোদন: ${userName(approvedBy)}` : ''));
    load();
  }

  load();
}
