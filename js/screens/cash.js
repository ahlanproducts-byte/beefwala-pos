// Cash: expenses and cash entries (offline), cash handover between branches and the daily closing
// (the digital Top Sheet) online.
import * as sync from '../sync.js';
import { state, bdate, can, canAlone, withinLimit, online, methods, cashMethodId, userName, branchName } from '../state.js';
import { el, taka, uuidv7, nowIso, timeText, round2 } from '../util.js';
import { toast, approval, field, table, tabs, errText, onlineOnly, loading, confirmBox, prompt } from '../ui.js';

const MOVE_TYPES = [
  { id: 'OWNER_CAPITAL_IN', label: 'মালিকের টাকা ড্রয়ারে (ধার/ইকুইটি)', sign: 1 },
  { id: 'CENTRAL_DEPOSIT', label: 'সেন্ট্রাল থেকে ক্যাশ জমা', sign: 1 },
  { id: 'CENTRAL_WITHDRAW', label: 'সেন্ট্রালে ক্যাশ তুলে নেওয়া', sign: -1 },
  { id: 'OTHER_IN', label: 'অন্যান্য ক্যাশ আসা', sign: 1 },
  { id: 'OTHER_OUT', label: 'অন্যান্য ক্যাশ যাওয়া', sign: -1 },
];
const moveLabel = (id) => (MOVE_TYPES.find((m) => m.id === id) || {}).label || id;
let tab = 'expense';

export function showCash(box) {
  const body = el('div');
  const defs = [
    { id: 'expense', label: 'খরচ', ok: can('EXPENSE_CREATE') },
    { id: 'move', label: 'ক্যাশ এন্ট্রি', ok: can('CASH_MOVE') },
    { id: 'handover', label: 'শাখার মধ্যে ক্যাশ', ok: can('CASH_HANDOVER') },
    { id: 'closing', label: 'দিনশেষ ক্লোজিং', ok: can('CLOSING_SUBMIT') || can('CLOSING_APPROVE') },
  ].filter((d) => d.ok);
  if (!defs.some((d) => d.id === tab)) tab = defs[0].id;
  const draw = () => { box.replaceChildren(el('div', { class: 'wrap' }, tabs(defs, (id) => { tab = id; draw(); }, tab), body)); ({ expense, move, handover, closing })[tab](body); };
  draw();
}

function expense(body) {
  const cats = state.boot.expenseCategories;
  const cat = el('select', {}, cats.map((c) => el('option', { value: c.categoryId }, c.name)));
  const desc = el('input', { placeholder: 'কী খরচ', id: 'expDesc' });
  const amt = el('input', { type: 'number', min: 1, inputmode: 'decimal', id: 'expAmount' });
  const method = el('select', {}, methods().map((m) => el('option', { value: m.methodId, selected: m.methodId === cashMethodId() }, m.name)));
  const remarks = el('input', { placeholder: 'মন্তব্য (ঐচ্ছিক)' });
  const listBox = el('div');
  const submit = async (e) => {
    e.preventDefault();
    const amount = round2(amt.value);
    if (!(amount > 0) || !desc.value.trim()) return toast('বিবরণ ও টাকা দিন', true);
    const c = cats.find((x) => x.categoryId === cat.value);
    let approvedBy = '';
    const overCat = c.approvalAbove > 0 && amount > c.approvalAbove;
    if (overCat && !canAlone('EXPENSE_APPROVE')) { approvedBy = await approval(`খরচ ${taka(amount)} অনুমোদন`, 'EXPENSE_APPROVE'); if (!approvedBy) return; }
    else if (overCat) approvedBy = state.user.userId;
    if (!withinLimit('EXPENSE_CREATE', 0, amount) && !approvedBy) {
      approvedBy = await approval(`খরচ ${taka(amount)} অনুমোদন`, 'EXPENSE_CREATE', 0, amount); if (!approvedBy) return;
    }
    const uuid = uuidv7();
    await sync.save('EXPENSE', { uuid, expenseId: uuid, categoryId: cat.value, description: desc.value.trim(), amount, methodId: method.value,
      remarks: remarks.value.trim(), userId: state.user.userId, approvedBy, businessDate: bdate(), createdAt: nowIso() }, bdate());
    toast(`খরচ ${taka(amount)} সেভ হয়েছে`);
    expense(body);
  };
  body.replaceChildren(el('div', { class: 'grid2' },
    el('form', { class: 'card', onsubmit: submit }, el('h3', {}, 'নতুন খরচ'), field('খাত', cat), field('বিবরণ', desc), field('টাকা', amt),
      field('কীভাবে দেওয়া হয়েছে', method), field('মন্তব্য', remarks), el('button', { class: 'btn wide' }, 'সেভ')),
    el('div', {}, el('h3', {}, 'আজকের খরচ (এই ডিভাইস)'), listBox)));
  sync.list('EXPENSE', bdate()).then((list) => listBox.replaceChildren(table([
    { key: 't', label: 'সময়', render: (r) => timeText(r.createdAt).slice(11) },
    { key: 'c', label: 'খাত', render: (r) => (cats.find((c) => c.categoryId === r.data.categoryId) || {}).name },
    { key: 'd', label: 'বিবরণ', render: (r) => r.data.description }, { key: 'a', label: 'টাকা', money: true, render: (r) => taka(r.data.amount) },
    { key: 's', label: 'সিঙ্ক', render: (r) => el('span', { class: 'chip ' + r.syncStatus, title: r.lastError || '' }, sync.STATUS_BN[r.syncStatus]) },
  ], list, { empty: 'আজ কোনো খরচ নেই' })));
}

function move(body) {
  const type = el('select', {}, MOVE_TYPES.map((m) => el('option', { value: m.id }, m.label)));
  const amt = el('input', { type: 'number', min: 1, inputmode: 'decimal' });
  const note = el('input', { placeholder: 'নোট' });
  const listBox = el('div');
  const submit = async (e) => {
    e.preventDefault();
    const amount = round2(amt.value);
    if (!(amount > 0)) return toast('টাকা দিন', true);
    let approvedBy = '';
    if (!canAlone('CASH_MOVE')) { approvedBy = await approval('ক্যাশ এন্ট্রি অনুমোদন', 'CASH_MOVE'); if (!approvedBy) return; }
    const uuid = uuidv7();
    await sync.save('CASH_MOVE', { uuid, entryId: uuid, moveType: type.value, amount, note: note.value.trim(), userId: state.user.userId,
      approvedBy, businessDate: bdate(), createdAt: nowIso() }, bdate());
    toast('ক্যাশ এন্ট্রি সেভ হয়েছে');
    move(body);
  };
  body.replaceChildren(el('div', { class: 'grid2' },
    el('form', { class: 'card', onsubmit: submit }, el('h3', {}, 'ড্রয়ারে ক্যাশ আসা/যাওয়া'),
      el('p', { class: 'hint' }, 'বিক্রি ও খরচ নিজে থেকে হিসাব হয়। এখানে শুধু মালিকের টাকা, সেন্ট্রালের জমা/তোলা ইত্যাদি লিখুন। অন্য শাখায় পাঠাতে "শাখার মধ্যে ক্যাশ" ব্যবহার করুন।'),
      field('ধরন', type), field('টাকা', amt), field('নোট', note), el('button', { class: 'btn wide' }, 'সেভ')),
    el('div', {}, el('h3', {}, 'আজকের এন্ট্রি (এই ডিভাইস)'), listBox)));
  sync.list('CASH_MOVE', bdate()).then((list) => listBox.replaceChildren(table([
    { key: 't', label: 'সময়', render: (r) => timeText(r.createdAt).slice(11) }, { key: 'm', label: 'ধরন', render: (r) => moveLabel(r.data.moveType) },
    { key: 'a', label: 'টাকা', render: (r) => taka((MOVE_TYPES.find((m) => m.id === r.data.moveType) || { sign: 1 }).sign * r.data.amount) },
    { key: 's', label: 'সিঙ্ক', render: (r) => el('span', { class: 'chip ' + r.syncStatus }, sync.STATUS_BN[r.syncStatus]) },
  ], list, { empty: 'আজ কিছু নেই' })));
}

async function handover(body) {
  if (onlineOnly(body)) return;
  loading(body);
  const myBranch = state.boot.branch.branchId;
  let list;
  try { list = (await online('listCashTransfers', { branchId: myBranch })).transfers; } catch (e) { body.replaceChildren(el('div', { class: 'err' }, errText(e))); return; }
  const to = el('select', {}, state.boot.branches.filter((b) => b.branchId !== myBranch).map((b) => el('option', { value: b.branchId, selected: b.isCashHub }, b.branchName)));
  const amt = el('input', { type: 'number', min: 1, inputmode: 'decimal' });
  const note = el('input', { placeholder: 'কে নিয়ে যাচ্ছেন' });
  const incoming = list.filter((t) => t.to_branch_id === myBranch && t.status === 'SENT');
  body.replaceChildren(el('div', { class: 'grid2' },
    el('form', { class: 'card', onsubmit: async (e) => {
      e.preventDefault();
      const a = round2(amt.value);
      if (!(a > 0)) return toast('টাকা দিন', true);
      if (!(await confirmBox(`${taka(a)} ${branchName(to.value)}-এ পাঠাবেন?`, 'পাঠান'))) return;
      try { await online('sendCash', { toBranchId: to.value, amount: a, note: note.value }); toast('পাঠানো হয়েছে; ওই শাখা গ্রহণ নিশ্চিত করবে'); handover(body); } catch (x) { toast(errText(x), true); }
    } }, el('h3', {}, `${state.boot.branch.branchName} থেকে ক্যাশ পাঠান`), field('কোন শাখায়', to), field('টাকা', amt), field('নোট', note), el('button', { class: 'btn wide' }, 'পাঠান')),
    el('div', {}, el('h3', {}, `গ্রহণের অপেক্ষায় (${incoming.length})`),
      table([{ key: 'from', label: 'থেকে', render: (t) => branchName(t.from_branch_id) }, { key: 'amount', label: 'টাকা', money: true },
        { key: 'sent_at', label: 'কখন', render: (t) => timeText(t.sent_at) }, { key: 'note', label: 'নোট' }], incoming, { empty: 'কিছু নেই',
        actions: (t) => [el('button', { class: 'btn small', onclick: async () => {
          const got = await prompt('গুনে কত পেলেন?', { type: 'number', value: t.amount, label: 'টাকা' });
          if (got === null) return;
          try { const r = await online('confirmCash', { cashTransferId: t.cash_transfer_id, receivedAmount: Number(got) }); toast(r.disputed ? 'পার্থক্য রেকর্ড হয়েছে' : 'গ্রহণ হয়েছে', r.disputed); handover(body); } catch (x) { toast(errText(x), true); }
        } }, 'গ্রহণ')] }),
      el('h3', {}, 'আগের লেনদেন'),
      table([{ key: 'business_date', label: 'তারিখ' }, { key: 'r', label: 'পথ', render: (t) => `${branchName(t.from_branch_id)} → ${branchName(t.to_branch_id)}` },
        { key: 'amount', label: 'পাঠানো', money: true }, { key: 'received_amount', label: 'পেয়েছে', money: true }, { key: 'status', label: 'অবস্থা' }],
        list.filter((t) => t.status !== 'SENT' || t.from_branch_id === myBranch).slice(-30).reverse(), { empty: 'নেই' }))));
}

async function closing(body) {
  if (onlineOnly(body)) return;
  const branches = state.user.branchIds === 'ALL' ? state.boot.branches : state.boot.branches.filter((b) => state.user.branchIds.includes(b.branchId));
  const br = el('select', {}, branches.map((b) => el('option', { value: b.branchId, selected: b.branchId === state.boot.branch.branchId }, b.branchName)));
  const date = el('input', { type: 'date', value: bdate() });
  const out = el('div');
  const hist = el('div');
  body.replaceChildren(el('div', { class: 'toolbar' }, field('শাখা', br), field('তারিখ', date)), out, el('h3', {}, 'আগের ক্লোজিং'), hist);
  br.addEventListener('change', load);
  date.addEventListener('change', load);

  async function load() {
    loading(out);
    try {
      const pending = (await sync.summary()).pending;
      const d = await online('closingDraft', { branchId: br.value, businessDate: date.value });
      const f = d.figures;
      const fromNames = d.branchInFrom && d.branchInFrom.length ? d.branchInFrom.join(', ') : 'অন্য শাখা';
      const lines = [
        ['শুরুর ক্যাশ (Beginning Balance)', f.opening_cash, f.opening_from === 'setting' ? 'প্রথম দিন: সেটিংস থেকে' : `${f.opening_from}-এর গোনা ক্যাশ`],
        ['ক্যাশ বিক্রি (Sell)', f.cash_sales], [`${fromNames} থেকে জমা (Branch Deposit)`, f.branch_cash_in],
        ['মালিকের টাকা (ধার)', f.owner_capital_in], ['সেন্ট্রাল ক্যাশ জমা (Central Cash Deposit)', f.central_deposit],
        ['অন্যান্য আসা', f.other_in], ['খরচ (Expense)', -f.cash_expenses], ['কাস্টমারকে ফেরত', -f.cash_refunds],
        ['সেন্ট্রালে তোলা (Central Cash Withdraw)', -f.central_withdraw], ['অন্য শাখায় পাঠানো', -f.branch_cash_out], ['অন্যান্য যাওয়া', -f.other_out],
      ];
      const actual = el('input', { type: 'number', min: 0, inputmode: 'decimal', id: 'actualCash' });
      const reason = el('input', { placeholder: 'পার্থক্য থাকলে কারণ', id: 'varReason' });
      const diff = el('div', { class: 'row grand' });
      actual.addEventListener('input', () => {
        const v = round2(Number(actual.value) - f.expected_cash);
        diff.textContent = actual.value === '' ? '' : v === 0 ? 'মিলে গেছে ✓' : `পার্থক্য ${taka(v)} (${v < 0 ? 'কম' : 'বেশি'})`;
        diff.className = 'row grand ' + (v === 0 ? 'good' : 'badtext');
      });
      const latest = d.latest;
      const status = latest ? `${latest.status === 'APPROVED' ? 'অনুমোদিত' : 'জমা দেওয়া হয়েছে'} · ভার্সন ${latest.version} · গোনা ${taka(latest.actual_cash)} · পার্থক্য ${taka(latest.cash_variance)}` : 'এখনও ক্লোজ হয়নি';
      out.replaceChildren(el('div', { class: 'grid2' },
        el('div', { class: 'card topsheet' }, el('h3', {}, `টপ শিট · ${branchName(br.value)} · ${date.value}`),
          el('table', { class: 'list' }, el('tbody', {}, lines.map(([k, v, hint]) => el('tr', {}, el('td', {}, k, hint ? el('div', { class: 'hint' }, hint) : null), el('td', { class: 'r' }, taka(v)))),
            el('tr', { class: 'grand' }, el('td', {}, 'ক্যাশ থাকার কথা (Cash In Hand)'), el('td', { class: 'r' }, taka(f.expected_cash)))))),
        el('div', { class: 'card' },
          el('h3', {}, 'বিক্রির সারাংশ'),
          el('p', {}, `বিল ${f.bills_total} (বাতিল ${f.bills_cancelled}) · নম্বর ${f.bill_no_range || '—'}`),
          f.bill_no_gaps ? el('p', { class: 'hint' }, `সংরক্ষিত কিন্তু ব্যবহার হয়নি: ${f.bill_no_gaps}`) : null,
          el('p', {}, `মোট ${taka(f.gross_sales)} · ডিসকাউন্ট ${taka(f.discounts + f.adjustments)} · বাতিল ${taka(f.cancelled_amount)} · VAT ${taka(f.vat)}`),
          el('p', { class: 'grand' }, `নিট বিক্রি ${taka(f.net_sales)}`),
          el('p', {}, Object.entries(f.payments_by_method || {}).map(([m, v]) => `${(methods().find((x) => x.methodId === m) || {}).name || m}: ${taka(v)}`).join(' · ')),
          el('p', { class: f.stock_count_done ? 'good' : 'hint' }, f.stock_count_done ? 'স্টক গণনা হয়েছে ✓' : 'স্টক গণনা এখনও হয়নি'),
          pending ? el('p', { class: 'badtext' }, `এই ডিভাইসে ${pending}টা রেকর্ড এখনও সিঙ্ক হয়নি — আগে সিঙ্ক করুন`) : null,
          d.pendingCashIn ? el('p', { class: 'badtext' }, `${d.pendingCashIn}টা ক্যাশ হ্যান্ডওভার গ্রহণের অপেক্ষায়`) : null,
          el('details', {}, el('summary', {}, 'ডিভাইস শেষ কবে সিঙ্ক করেছে'), el('ul', {}, d.devices.map((x) => el('li', {}, `${x.name}: ${timeText(x.lastSeenAt)}`)))),
          el('p', { class: 'hint' }, 'অবস্থা: ' + status),
          (!latest || latest.status !== 'APPROVED') && can('CLOSING_SUBMIT') ? el('form', { onsubmit: async (e) => {
            e.preventDefault();
            if (actual.value === '') return toast('গোনা ক্যাশ লিখুন', true);
            try {
              const r = await online('submitClosing', { branchId: br.value, businessDate: date.value, actualCash: Number(actual.value), varianceReason: reason.value });
              toast(`ক্লোজিং জমা হয়েছে · পার্থক্য ${taka(r.variance)}`); load();
            } catch (x) { toast(errText(x), true, 6000); }
          } }, field('গুনে পাওয়া ক্যাশ (৳)', actual), diff, field('কারণ', reason), el('button', { class: 'btn wide' }, latest ? 'আবার জমা দিন' : 'ক্লোজিং জমা দিন')) : null,
          latest && latest.status === 'SUBMITTED' && can('CLOSING_APPROVE') ? el('button', { class: 'btn wide', onclick: async () => {
            try { await online('approveClosing', { closingId: latest.closing_id }); toast('অনুমোদিত — দিনটা লক হলো'); load(); } catch (x) { toast(errText(x), true); }
          } }, 'অনুমোদন দিন') : null,
          latest && latest.status === 'APPROVED' && can('CLOSING_CORRECT') ? el('button', { class: 'btn secondary wide', onclick: async () => {
            const why = await prompt('সংশোধনের কারণ', { label: 'কেন আবার খুলছেন' });
            if (!why) return;
            try { await online('reopenClosing', { closingId: latest.closing_id, reason: why }); toast('আবার খোলা হলো; নতুন করে জমা দিন'); load(); } catch (x) { toast(errText(x), true); }
          } }, 'সংশোধনের জন্য খুলুন') : null)));
      const h = await online('listClosings', { branchId: br.value });
      hist.replaceChildren(table([{ key: 'business_date', label: 'তারিখ' }, { key: 'status', label: 'অবস্থা', render: (c) => c.status + (c.changedAfterClose ? ' ⚠ পরে বদলেছে' : '') },
        { key: 'expected_cash', label: 'থাকার কথা', money: true }, { key: 'actual_cash', label: 'গোনা', money: true },
        { key: 'cash_variance', label: 'পার্থক্য', money: true }, { key: 'variance_reason', label: 'কারণ' },
        { key: 'closed_by', label: 'জমা', render: (c) => userName(c.closed_by) }, { key: 'approved_by', label: 'অনুমোদন', render: (c) => userName(c.approved_by) || '' }],
        h.closings.slice(0, 31), { empty: 'এখনও কোনো ক্লোজিং নেই' }));
    } catch (e) { out.replaceChildren(el('div', { class: 'err' }, errText(e))); }
  }
  load();
}
