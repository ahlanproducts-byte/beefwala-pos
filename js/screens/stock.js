// Finished-food stock: entries (offline), transfers, daily count and balance (online).
import * as sync from '../sync.js';
import { state, bdate, can, canAlone, online, myLocations, products } from '../state.js';
import { el, uuidv7, nowIso, qtyText, timeText } from '../util.js';
import { toast, modal, approval, field, table, tabs, errText, onlineOnly, loading, confirmBox } from '../ui.js';

const DOC_TYPES = [
  { id: 'PRODUCTION', label: 'উৎপাদন (তৈরি হয়েছে)', perm: 'STOCK_PRODUCE' },
  { id: 'RECEIVE_EXTERNAL', label: 'বাইরে থেকে গ্রহণ', perm: 'STOCK_PRODUCE' },
  { id: 'WASTAGE', label: 'নষ্ট (wastage)', perm: 'STOCK_WASTAGE' },
  { id: 'INTERNAL_USE', label: 'নিজেরা খেয়েছে/স্টাফ খাবার', perm: 'STOCK_WASTAGE' },
  { id: 'ADJUSTMENT', label: 'স্টক সমন্বয় (+/−)', perm: 'STOCK_ADJUST' },
];
const docLabel = (id) => (DOC_TYPES.find((d) => d.id === id) || {}).label || id;
const stockItems = () => products().filter((p) => p.stockType !== 'NONE');
const allLocations = () => state.boot.locations;
const locName = (id) => (allLocations().find((l) => l.locationId === id) || {}).name || id;
const unitOf = (pid) => { const p = stockItems().find((x) => x.productId === pid); return p ? (p.baseUnit === 'KG' ? 'কেজি' : 'পিস') : ''; };

let tab = 'entry';

export function showStock(box) {
  const body = el('div');
  const defs = [
    { id: 'entry', label: 'এন্ট্রি', ok: DOC_TYPES.some((d) => can(d.perm)) },
    { id: 'transfer', label: 'ট্রান্সফার', ok: can('STOCK_TRANSFER') },
    { id: 'count', label: 'দিনশেষের গণনা', ok: can('STOCK_COUNT') },
    { id: 'balance', label: 'বর্তমান স্টক', ok: can('REPORT_STOCK') || can('STOCK_COUNT') || can('STOCK_TRANSFER') },
  ].filter((d) => d.ok);
  if (!defs.some((d) => d.id === tab)) tab = defs[0].id;
  const draw = () => {
    box.replaceChildren(el('div', { class: 'wrap' }, tabs(defs, (id) => { tab = id; draw(); }, tab), body));
    ({ entry, transfer, count, balance })[tab](body);
  };
  draw();
}

function lineEditor(locks = {}) {
  const lines = [];
  const wrap = el('div', { class: 'lines-edit' });
  const add = (pid = '', qty = '') => {
    const prod = el('select', {}, el('option', { value: '' }, '— আইটেম —'), stockItems().map((p) => el('option', { value: p.productId, selected: p.productId === pid }, p.nameBn)));
    const q = el('input', { type: 'number', step: 'any', value: qty, placeholder: 'পরিমাণ', min: locks.allowNegative ? null : 0 });
    const unit = el('span', { class: 'hint' }, unitOf(pid));
    prod.addEventListener('change', () => { unit.textContent = unitOf(prod.value); });
    const row = el('div', { class: 'payrow' }, prod, q, unit, el('button', { type: 'button', class: 'btn secondary small', onclick: () => { row.remove(); lines.splice(lines.indexOf(l), 1); } }, '✕'));
    const l = { prod, q, row };
    lines.push(l);
    wrap.append(row);
  };
  add();
  return { node: el('div', {}, wrap, el('button', { type: 'button', class: 'btn secondary small', onclick: () => add() }, '+ আরেকটা আইটেম')),
    values: () => lines.filter((l) => l.prod.value && Number(l.q.value)).map((l) => ({ productId: l.prod.value, qty: Number(l.q.value) })) };
}

function entry(body) {
  const types = DOC_TYPES.filter((d) => can(d.perm));
  const type = el('select', {}, types.map((d) => el('option', { value: d.id }, d.label)));
  const locs = myLocations();
  const loc = el('select', {}, locs.map((l) => el('option', { value: l.locationId, selected: l.locationId === state.boot.branch.defaultLocationId }, l.name)));
  const reason = el('input', { placeholder: 'নষ্ট/সমন্বয়ের কারণ' });
  let editor = lineEditor();
  const holder = el('div', {}, editor.node);
  type.addEventListener('change', () => { editor = lineEditor({ allowNegative: type.value === 'ADJUSTMENT' }); holder.replaceChildren(editor.node); });
  const listBox = el('div');
  const submit = async (e) => {
    e.preventDefault();
    const lines = editor.values();
    if (!lines.length) return toast('আইটেম ও পরিমাণ দিন', true);
    if (['WASTAGE', 'ADJUSTMENT'].includes(type.value) && !reason.value.trim()) return toast('কারণ লিখুন', true);
    const p = DOC_TYPES.find((d) => d.id === type.value).perm;
    let approvedBy = '';
    if (!canAlone(p)) { approvedBy = await approval('স্টক এন্ট্রি অনুমোদন', p); if (!approvedBy) return; }
    const uuid = uuidv7();
    await sync.save('STOCK_DOC', { uuid, docId: uuid, docType: type.value, locationId: loc.value, lines, reason: reason.value.trim(),
      userId: state.user.userId, approvedBy, businessDate: bdate(), createdAt: nowIso() }, bdate());
    toast('স্টক এন্ট্রি সেভ হয়েছে');
    entry(body);
  };
  body.replaceChildren(el('div', { class: 'grid2' },
    el('form', { class: 'card', onsubmit: submit }, el('h3', {}, 'স্টক এন্ট্রি'),
      el('p', { class: 'hint' }, 'ইন্টারনেট ছাড়াও করা যায়। কেজির আইটেম কেজিতে, পিসের আইটেম পিসে লিখুন। বিক্রির সময় কেজি কাটা হয় না — দিনশেষের গণনায় হিসাব হয়।'),
      field('ধরন', type), field('কোথায়', loc), holder, field('কারণ / নোট', reason), el('button', { class: 'btn wide' }, 'সেভ')),
    el('div', {}, el('h3', {}, 'আজকের এন্ট্রি (এই ডিভাইস)'), listBox)));
  sync.list('STOCK_DOC', bdate()).then((list) => listBox.replaceChildren(table([
    { key: 't', label: 'সময়', render: (r) => timeText(r.createdAt).slice(11) }, { key: 'type', label: 'ধরন', render: (r) => docLabel(r.data.docType) },
    { key: 'loc', label: 'কোথায়', render: (r) => locName(r.data.locationId) },
    { key: 'lines', label: 'আইটেম', render: (r) => r.data.lines.map((l) => `${(stockItems().find((p) => p.productId === l.productId) || {}).nameBn} ${qtyText(l.qty)} ${unitOf(l.productId)}`).join(', ') },
    { key: 's', label: 'সিঙ্ক', render: (r) => el('span', { class: 'chip ' + r.syncStatus, title: r.lastError || '' }, sync.STATUS_BN[r.syncStatus]) },
  ], list, { empty: 'আজ কোনো এন্ট্রি নেই' })));
}

async function transfer(body) {
  if (onlineOnly(body)) return;
  loading(body);
  let data;
  try { data = await online('listTransfers', {}); } catch (e) { body.replaceChildren(el('div', { class: 'err' }, errText(e))); return; }
  const mine = myLocations().map((l) => l.locationId);
  const incoming = data.transfers.filter((t) => t.status === 'DISPATCHED' && mine.includes(t.to_location_id));
  const outgoing = data.transfers.filter((t) => t.status === 'DISPATCHED' && mine.includes(t.from_location_id));
  const history = data.transfers.filter((t) => t.status !== 'DISPATCHED').slice(0, 30);

  const from = el('select', {}, myLocations().map((l) => el('option', { value: l.locationId }, l.name)));
  const to = el('select', {}, allLocations().map((l) => el('option', { value: l.locationId }, l.name)));
  const remarks = el('input', { placeholder: 'নোট (ঐচ্ছিক)' });
  const editor = lineEditor();
  const send = async (e) => {
    e.preventDefault();
    const lines = editor.values();
    if (!lines.length) return toast('আইটেম ও পরিমাণ দিন', true);
    if (from.value === to.value) return toast('একই জায়গায় পাঠানো যায় না', true);
    try {
      const r = await online('dispatchTransfer', { fromLocationId: from.value, toLocationId: to.value, lines, remarks: remarks.value });
      toast(`ট্রান্সফার ${r.transferNo} পাঠানো হয়েছে`);
      transfer(body);
    } catch (x) { toast(errText(x), true); }
  };
  const itemsText = (t) => t.items.map((i) => `${i.product_name} ${qtyText(i.dispatched_qty)}${i.received_qty !== null ? ' → ' + qtyText(i.received_qty) : ''} ${i.unit === 'KG' ? 'কেজি' : 'পিস'}`).join(', ');
  body.replaceChildren(el('div', { class: 'grid2' },
    el('form', { class: 'card', onsubmit: send }, el('h3', {}, 'নতুন ট্রান্সফার পাঠান'),
      el('p', { class: 'hint' }, 'পাঠানোর সাথে সাথে স্টক এখান থেকে কমে "পথে আছে" হবে; গন্তব্য গ্রহণ করলে সেখানে যোগ হবে।'),
      field('কোথা থেকে', from), field('কোথায়', to), editor.node, field('নোট', remarks), el('button', { class: 'btn wide' }, 'পাঠান')),
    el('div', {},
      el('h3', {}, `আসছে — গ্রহণ করুন (${incoming.length})`),
      table([{ key: 'transfer_no', label: 'নং' }, { key: 'from', label: 'থেকে', render: (t) => locName(t.from_location_id) }, { key: 'i', label: 'আইটেম', render: itemsText }],
        incoming, { empty: 'কিছু আসছে না', actions: (t) => [el('button', { class: 'btn small', onclick: () => receive(t) }, 'গ্রহণ')] }),
      el('h3', {}, `পাঠানো, এখনও পৌঁছায়নি (${outgoing.length})`),
      table([{ key: 'transfer_no', label: 'নং' }, { key: 'to', label: 'যাচ্ছে', render: (t) => locName(t.to_location_id) }, { key: 'i', label: 'আইটেম', render: itemsText },
        { key: 'd', label: 'কখন', render: (t) => timeText(t.dispatched_at) }], outgoing, { empty: 'নেই',
        actions: (t) => [el('button', { class: 'btn secondary small', onclick: async () => {
          if (!(await confirmBox('ট্রান্সফারটা বাতিল করবেন? স্টক আবার এখানে ফিরবে।'))) return;
          try { await online('cancelTransfer', { transferId: t.transfer_id, reason: 'cancelled' }); transfer(body); } catch (x) { toast(errText(x), true); }
        } }, 'বাতিল')] }),
      el('h3', {}, 'আগের ট্রান্সফার'),
      table([{ key: 'transfer_no', label: 'নং' }, { key: 'status', label: 'অবস্থা' }, { key: 'r', label: 'পথ', render: (t) => `${locName(t.from_location_id)} → ${locName(t.to_location_id)}` },
        { key: 'i', label: 'আইটেম', render: itemsText }], history, { empty: 'নেই' }))));

  async function receive(t) {
    const res = await modal(`গ্রহণ: ${t.transfer_no}`, (close) => {
      const rows = t.items.map((i) => ({ i, got: el('input', { type: 'number', step: 'any', min: 0, value: i.dispatched_qty }), dmg: el('input', { type: 'number', step: 'any', min: 0, placeholder: 'নষ্ট' }), rem: el('input', { placeholder: 'মন্তব্য' }) }));
      return el('form', { onsubmit: (e) => { e.preventDefault(); close(rows.map((r) => ({ transferItemId: r.i.transfer_item_id, receivedQty: Number(r.got.value), damageQty: Number(r.dmg.value) || 0, remark: r.rem.value }))); } },
        el('p', { class: 'hint' }, 'যা আসলে পেয়েছেন তা লিখুন। কম হলে পার্থক্য "ঘাটতি" হিসেবে রেকর্ড হবে।'),
        rows.map((r) => el('div', { class: 'payrow' }, el('span', {}, `${r.i.product_name} (পাঠানো ${qtyText(r.i.dispatched_qty)})`), r.got, r.dmg, r.rem)),
        el('button', { class: 'btn wide' }, 'গ্রহণ নিশ্চিত করুন'));
    }, { wide: true });
    if (!res) return;
    try { await online('receiveTransfer', { transferId: t.transfer_id, lines: res }); toast('গ্রহণ হয়েছে'); transfer(body); } catch (x) { toast(errText(x), true); }
  }
}

async function count(body) {
  if (onlineOnly(body)) return;
  const loc = el('select', {}, myLocations().map((l) => el('option', { value: l.locationId, selected: l.locationId === state.boot.branch.defaultLocationId }, l.name)));
  const date = el('input', { type: 'date', value: bdate() });
  const sheet = el('div');
  const load = async () => {
    loading(sheet);
    try {
      const r = await online('countSheet', { locationId: loc.value, businessDate: date.value });
      if (r.done) { sheet.replaceChildren(el('div', { class: 'card notice' }, 'এই তারিখের গণনা সেভ হয়ে গেছে। ভুল হলে "স্টক সমন্বয়" এন্ট্রি দিন। রিপোর্টে বিস্তারিত দেখুন।')); return; }
      const inputs = {};
      const rows = r.lines.map((l) => ({ ...l, inp: (inputs[l.productId] = el('input', { type: 'number', step: 'any', min: 0, class: 'small-in', 'data-product': l.productId })) }));
      sheet.replaceChildren(
        el('p', { class: 'hint' }, 'প্রতিটা আইটেম ওজন/গুনে যা আছে লিখুন। কেজির আইটেমে খরচ = থাকার কথা − আছে; গড়/প্লেট শুধু রিপোর্টের জন্য।'),
        table([{ key: 'name', label: 'আইটেম' }, { key: 'u', label: 'একক', render: (x) => (x.unit === 'KG' ? 'কেজি' : 'পিস') },
          { key: 'opening', label: 'শুরু' }, { key: 'in', label: 'এসেছে/তৈরি', render: (x) => qtyText(x.received + x.produced) },
          { key: 'out', label: 'গেছে/নষ্ট', render: (x) => qtyText(x.transferOut + x.wastage + x.internalUse + x.pieceSold) },
          { key: 'expected', label: 'থাকার কথা' }, { key: 'platesSold', label: 'বিক্রি (প্লেট/পিস)' },
          { key: 'avg7', label: '৭ দিনের গড়/প্লেট', render: (x) => (x.avg7 ? qtyText(x.avg7) : '—') },
          { key: 'a', label: 'আসলে আছে', render: (x) => x.inp }], rows, { empty: 'এই লোকেশনে আজ কোনো স্টক নড়াচড়া নেই' }),
        rows.length ? el('button', { class: 'btn', onclick: async () => {
          const counts = rows.map((x) => ({ productId: x.productId, actual: x.inp.value === '' ? '' : Number(x.inp.value) }));
          if (counts.some((c) => c.actual === '')) return toast('সব আইটেমের পরিমাণ দিন (০ হলে ০ লিখুন)', true);
          try {
            const res = await online('submitCount', { locationId: loc.value, businessDate: date.value, counts });
            toast(res.flagged ? `সেভ হয়েছে — ${res.flagged}টা আইটেমে অস্বাভাবিক পার্থক্য, রিভিউ দরকার` : 'গণনা সেভ হয়েছে', !!res.flagged, 6000);
            load();
          } catch (x) { toast(errText(x), true); }
        } }, 'গণনা সেভ করুন') : null);
    } catch (e) { sheet.replaceChildren(el('div', { class: 'err' }, errText(e))); }
  };
  loc.addEventListener('change', load);
  date.addEventListener('change', load);
  body.replaceChildren(el('div', { class: 'toolbar' }, field('লোকেশন', loc), field('তারিখ', date)), sheet);
  load();
}

async function balance(body) {
  if (onlineOnly(body)) return;
  loading(body);
  try {
    const r = await online('stockBalance', {});
    body.replaceChildren(el('p', { class: 'hint' }, `পথে আছে এমন ট্রান্সফার: ${r.pendingTransfers}`),
      table([{ key: 'location_name', label: 'লোকেশন' }, { key: 'product_name', label: 'আইটেম' }, { key: 'qty', label: 'পরিমাণ' },
        { key: 'unit', label: 'একক', render: (x) => (x.unit === 'KG' ? 'কেজি' : 'পিস') }],
        r.rows.filter((x) => x.location_id !== 'TRANSFER_LOSS'), { empty: 'কোনো স্টক নেই' }));
  } catch (e) { body.replaceChildren(el('div', { class: 'err' }, errText(e))); }
}
