// Dashboard and reports. Head Office sees all branches; everyone else sees only their own (enforced on the server).
import { state, bdate, can, online, products } from '../state.js';
import { el, taka, qtyText, addDays, timeText } from '../util.js';
import { field, table, tabs, errText, onlineOnly, loading, downloadCsv, printReport, select } from '../ui.js';

const REPORTS = [
  { group: 'বিক্রি', perm: 'REPORT_SALES', items: [
    ['sales_daily', 'দৈনিক বিক্রি'], ['sales_monthly', 'মাসিক বিক্রি'], ['sales_branch', 'শাখা তুলনা'], ['sales_product', 'আইটেম অনুযায়ী'],
    ['sales_category', 'ক্যাটাগরি অনুযায়ী'], ['sales_hourly', 'ঘণ্টা অনুযায়ী'], ['sales_cashier', 'ক্যাশিয়ার অনুযায়ী'],
    ['sales_order_type', 'অর্ডারের ধরন অনুযায়ী'], ['bills', 'সব বিল'], ['discounts', 'ডিসকাউন্ট'], ['cancellations', 'বাতিল বিল'],
    ['payments', 'পেমেন্ট মাধ্যম'], ['customer_due', 'কাস্টমারের বাকি']] },
  { group: 'স্টক', perm: 'REPORT_STOCK', items: [
    ['stock_balance', 'বর্তমান স্টক'], ['stock_movement', 'স্টক নড়াচড়া'], ['wastage', 'নষ্ট/ঘাটতি'], ['stock_counts', 'গণনা ও পার্থক্য'], ['transfers', 'ট্রান্সফার']] },
  { group: 'ক্যাশ', perm: 'REPORT_CASH', items: [
    ['cash_position', 'শাখার ক্যাশ অবস্থা'], ['closings', 'দিনশেষ ক্লোজিং'], ['cash_ledger', 'ক্যাশ লেজার'], ['expenses', 'খরচ'],
    ['expense_category', 'খাত অনুযায়ী খরচ'], ['cash_transfers', 'শাখার মধ্যে ক্যাশ']] },
];
const FILTERS = {
  sales_product: ['categoryId', 'orderType'], sales_category: ['orderType'], bills: ['orderType', 'status', 'methodId'],
  stock_balance: ['locationId', 'productId'], stock_movement: ['locationId', 'productId'], wastage: ['locationId'], stock_counts: ['productId'],
  expenses: ['expCategoryId'], transfers: ['transferStatus'],
};
let tab = 'dash';
let last = { type: 'sales_daily', from: null, to: null, branchId: '' };

export function showReports(box) {
  if (onlineOnly(box)) return;
  const body = el('div');
  const draw = () => { box.replaceChildren(el('div', { class: 'wrap wide' }, tabs([{ id: 'dash', label: 'ড্যাশবোর্ড' }, { id: 'rep', label: 'রিপোর্ট' }].filter((t) => t.id === 'rep' || can('REPORT_SALES')),
    (id) => { tab = id; draw(); }, tab), body)); (tab === 'dash' && can('REPORT_SALES') ? dashboard : reports)(body); };
  draw();
}

function branchSelect(value) {
  const all = state.user.branchIds === 'ALL';
  const list = all ? state.boot.branches : state.boot.branches.filter((b) => state.user.branchIds.includes(b.branchId));
  const opts = (all || list.length > 1 ? [['', 'সব শাখা']] : []).concat(list.map((b) => [b.branchId, b.branchName]));
  return select(opts, value);
}

function bars(rows, label, value, fmt = taka) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r[value])));
  return el('div', { class: 'bars' }, rows.map((r) => el('div', { class: 'bar-row' }, el('span', { class: 'bl' }, r[label]),
    el('span', { class: 'bt' }, el('span', { class: 'bf', style: `width:${Math.round(Math.abs(r[value]) / max * 100)}%` })), el('span', { class: 'bv' }, fmt(r[value])))));
}

async function dashboard(body) {
  const today = bdate();
  const range = select([['today', 'আজ'], ['yesterday', 'গতকাল'], ['7', 'শেষ ৭ দিন'], ['month', 'এই মাস'], ['30', 'শেষ ৩০ দিন']], 'today');
  const br = branchSelect('');
  const out = el('div');
  body.replaceChildren(el('div', { class: 'toolbar' }, field('সময়', range), field('শাখা', br)), out);
  const load = async () => {
    const r = range.value;
    const from = r === 'today' ? today : r === 'yesterday' ? addDays(today, -1) : r === 'month' ? today.slice(0, 8) + '01' : addDays(today, -(Number(r) - 1));
    const to = r === 'yesterday' ? addDays(today, -1) : today;
    loading(out);
    try {
      const d = await online('dashboard', { from, to, branchId: br.value });
      const k = d.kpi;
      const card = (label, v, sub) => el('div', { class: 'kpi' }, el('div', { class: 'k' }, label), el('div', { class: 'v' }, v), sub ? el('div', { class: 'hint' }, sub) : null);
      const alerts = [
        d.pendingTransfers ? `${d.pendingTransfers}টা স্টক ট্রান্সফার পথে আছে` : null,
        d.pendingCash ? `${d.pendingCash}টা ক্যাশ হ্যান্ডওভার গ্রহণের অপেক্ষায়` : null,
        d.flaggedCounts ? `${d.flaggedCounts}টা স্টক গণনায় অস্বাভাবিক পার্থক্য` : null,
      ].filter(Boolean);
      out.replaceChildren(
        el('div', { class: 'kpis' }, card('নিট বিক্রি', taka(k.net), `${k.bills} বিল · গড় ${taka(k.avg)}`), card('ডিসকাউন্ট', taka(k.discounts)),
          card('বাতিল', taka(k.cancelled), `${k.cancelledBills} বিল`), card('খরচ', taka(k.expenses)), k.vat ? card('VAT', taka(k.vat)) : null),
        alerts.length ? el('div', { class: 'card notice' }, alerts.map((a) => el('div', {}, '⚠ ' + a))) : null,
        el('div', { class: 'grid2' },
          el('div', { class: 'card' }, el('h3', {}, 'শাখা অনুযায়ী'), table([{ key: 'name', label: 'শাখা' }, { key: 'bills', label: 'বিল' }, { key: 'net', label: 'নিট বিক্রি', money: true },
            { key: 'expenses', label: 'খরচ', money: true }], d.byBranch, { empty: 'বিক্রি নেই' })),
          el('div', { class: 'card' }, el('h3', {}, 'পেমেন্ট মাধ্যম'), bars(d.byMethod, 'method', 'amount')),
          d.byDay.length > 1 ? el('div', { class: 'card' }, el('h3', {}, 'দিন অনুযায়ী নিট বিক্রি'), bars(d.byDay, 'date', 'net')) : null,
          el('div', { class: 'card' }, el('h3', {}, 'সবচেয়ে বেশি বিক্রি'), bars(d.topProducts.map((p) => ({ ...p, label: `${p.name} (${qtyText(p.qty)})` })), 'label', 'amount')),
          d.cashPosition.length ? el('div', { class: 'card' }, el('h3', {}, 'ক্যাশ অবস্থা (আজ)'), table([{ key: 'branch', label: 'শাখা' }, { key: 'expected', label: 'ড্রয়ারে থাকার কথা', money: true },
            { key: 'closing', label: 'ক্লোজিং', render: (x) => ({ OPEN: 'খোলা', SUBMITTED: 'জমা দেওয়া', APPROVED: 'অনুমোদিত' }[x.closing] || x.closing) }], d.cashPosition)) : null,
          el('div', { class: 'card' }, el('h3', {}, 'ডিভাইস'), table([{ key: 'name', label: 'ডিভাইস' }, { key: 'branch', label: 'শাখা' },
            { key: 'lastSeenAt', label: 'শেষ যোগাযোগ', render: (x) => timeText(x.lastSeenAt) }], d.devices))));
    } catch (e) { out.replaceChildren(el('div', { class: 'err' }, errText(e))); }
  };
  range.addEventListener('change', load);
  br.addEventListener('change', load);
  load();
}

function reports(body) {
  const groups = REPORTS.filter((g) => can(g.perm));
  if (!groups.some((g) => g.items.some((i) => i[0] === last.type))) last.type = groups[0].items[0][0];
  const type = el('select', {}, groups.map((g) => el('optgroup', { label: g.group }, g.items.map(([id, l]) => el('option', { value: id, selected: id === last.type }, l)))));
  const from = el('input', { type: 'date', value: last.from || bdate().slice(0, 8) + '01' });
  const to = el('input', { type: 'date', value: last.to || bdate() });
  const br = branchSelect(last.branchId);
  const extra = el('div', { class: 'toolbar' });
  const out = el('div');
  const f = {};
  const drawFilters = () => {
    extra.replaceChildren();
    for (const k of FILTERS[type.value] || []) {
      if (k === 'categoryId') f[k] = select([['', 'সব']].concat(state.boot.categories.map((c) => [c.categoryId, c.nameBn])), '');
      if (k === 'orderType') f[k] = select([['', 'সব'], ['DINE_IN', 'ডাইন-ইন'], ['TAKEAWAY', 'টেকঅ্যাওয়ে'], ['DELIVERY', 'ডেলিভারি']], '');
      if (k === 'status') f[k] = select([['', 'সব'], ['COMPLETED', 'সম্পন্ন'], ['PART_CANCELLED', 'আংশিক বাতিল'], ['CANCELLED', 'বাতিল']], '');
      if (k === 'methodId') f[k] = select([['', 'সব']].concat(state.boot.paymentMethods.map((m) => [m.methodId, m.name])), '');
      if (k === 'locationId') f[k] = select([['', 'সব']].concat(state.boot.locations.map((l) => [l.locationId, l.name])), '');
      if (k === 'productId') f[k] = select([['', 'সব']].concat(products().filter((p) => p.stockType !== 'NONE').map((p) => [p.productId, p.nameBn])), '');
      if (k === 'expCategoryId') f[k] = select([['', 'সব']].concat(state.boot.expenseCategories.map((c) => [c.categoryId, c.name])), '');
      if (k === 'transferStatus') f[k] = select([['', 'সব'], ['DISPATCHED', 'পথে'], ['RECEIVED', 'গৃহীত'], ['CANCELLED', 'বাতিল']], '');
      extra.append(field({ categoryId: 'ক্যাটাগরি', orderType: 'ধরন', status: 'অবস্থা', methodId: 'পেমেন্ট', locationId: 'লোকেশন', productId: 'আইটেম',
        expCategoryId: 'খাত', transferStatus: 'অবস্থা' }[k], f[k]));
    }
  };
  type.addEventListener('change', drawFilters);
  drawFilters();
  const run = async () => {
    last = { type: type.value, from: from.value, to: to.value, branchId: br.value };
    const p = { type: type.value, from: from.value, to: to.value, branchId: br.value };
    for (const k of FILTERS[type.value] || []) {
      const v = f[k] && f[k].value;
      if (!v) continue;
      if (k === 'expCategoryId') p.categoryId = v; else if (k === 'transferStatus') p.status = v; else p[k] = v;
    }
    loading(out);
    try {
      const r = await online('report', p);
      const title = type.selectedOptions[0].textContent;
      const sub = `${from.value} থেকে ${to.value} · ${br.selectedOptions[0].textContent} · তৈরি ${timeText(r.generatedAt)}`;
      out.replaceChildren(el('div', { class: 'toolbar' }, el('b', {}, `${title} — ${r.rows.length} সারি`),
        el('button', { class: 'btn secondary small', onclick: () => downloadCsv(`${type.value}_${from.value}_${to.value}.csv`, r.columns, r.rows) }, 'Excel (CSV)'),
        el('button', { class: 'btn secondary small', onclick: () => printReport(`Beefwala · ${title}`, sub, r.columns, r.rows, r.totals) }, 'প্রিন্ট / PDF')),
        table(r.columns, r.rows, { totals: r.totals, empty: 'এই সময়ে কিছু নেই' }));
    } catch (e) { out.replaceChildren(el('div', { class: 'err' }, errText(e))); }
  };
  body.replaceChildren(el('div', { class: 'toolbar' }, field('রিপোর্ট', type), field('থেকে', from), field('পর্যন্ত', to), field('শাখা', br),
    el('button', { class: 'btn', onclick: run, id: 'runReport' }, 'দেখুন')), extra, out);
}
