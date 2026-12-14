// Administration: menu and prices, branches and locations, users and permissions, payment methods,
// expense categories, settings, devices and sync monitor, audit log. All online; all audited on the server.
import { state, can, online, refreshBoot } from '../state.js';
import { el, taka, timeText } from '../util.js';
import { toast, modal, field, table, tabs, errText, onlineOnly, loading, select } from '../ui.js';

let tab = null;

export function showAdmin(box) {
  if (onlineOnly(box)) return;
  const defs = [
    { id: 'menu', label: 'মেনু ও দাম', ok: can('MENU_EDIT') || can('PRICE_EDIT') || can('SOLD_OUT') },
    { id: 'branches', label: 'শাখা ও লোকেশন', ok: can('ADMIN_BRANCHES') },
    { id: 'users', label: 'ইউজার', ok: can('ADMIN_USERS') },
    { id: 'perms', label: 'রোল ও অনুমতি', ok: can('ADMIN_USERS') },
    { id: 'lists', label: 'পেমেন্ট ও খরচের খাত', ok: can('ADMIN_SETTINGS') },
    { id: 'settings', label: 'সেটিংস', ok: can('ADMIN_SETTINGS') },
    { id: 'devices', label: 'ডিভাইস ও সিঙ্ক', ok: can('SYNC_MONITOR') || can('ADMIN_BRANCHES') },
    { id: 'audit', label: 'অডিট লগ', ok: can('AUDIT_VIEW') },
  ].filter((d) => d.ok);
  if (!defs.some((d) => d.id === tab)) tab = defs[0].id;
  const body = el('div');
  const draw = () => { box.replaceChildren(el('div', { class: 'wrap wide' }, tabs(defs, (id) => { tab = id; draw(); }, tab), body));
    ({ menu, branches, users, perms, lists, settings, devices, audit })[tab](body); };
  draw();
}

const list = async (entity) => (await online('adminList', { entity })).rows;
const fail = (body, e) => body.replaceChildren(el('div', { class: 'err' }, errText(e)));

/** Generic edit dialog from a field list. Returns the edited object or null. */
function editForm(title, obj, fields, extra = []) {
  return modal(title, (close) => {
    const inputs = {};
    const nodes = fields.map((f) => {
      let inp;
      const v = obj[f.key];
      if (f.type === 'select') inp = select(f.options, v ?? f.default);
      else if (f.type === 'bool') inp = select([['TRUE', 'হ্যাঁ'], ['FALSE', 'না']], v === true || v === 'TRUE' ? 'TRUE' : (v === undefined || v === '' ? (f.default || 'FALSE') : 'FALSE'));
      else if (f.type === 'textarea') inp = el('textarea', { rows: 3 }, v ?? '');
      else inp = el('input', { type: f.type || 'text', value: v ?? f.default ?? '', step: 'any', placeholder: f.placeholder || '' });
      inputs[f.key] = inp;
      return field(f.label, inp, f.hint);
    });
    return el('form', { onsubmit: (e) => {
      e.preventDefault();
      const out = { ...obj };
      for (const f of fields) {
        const raw = inputs[f.key].value;
        out[f.key] = f.type === 'bool' ? raw === 'TRUE' : f.type === 'number' ? (raw === '' ? '' : Number(raw)) : raw.trim();
        if (f.required && (out[f.key] === '' || out[f.key] == null)) return toast(`${f.label} দিন`, true);
      }
      close(out);
    } }, nodes, extra, el('button', { class: 'btn wide' }, 'সেভ'));
  }, { wide: true });
}

// ---------------------------------------------------------------- menu & prices
async function menu(body) {
  loading(body);
  let cats, prods, ph;
  try { [cats, prods] = await Promise.all([list('CATEGORIES'), list('PRODUCTS')]); } catch (e) { return fail(body, e); }
  const catName = (id) => (cats.find((c) => c.category_id === id) || {}).name_bn || id;
  const soldOut = new Set(state.boot.products.filter((p) => p.soldOut).map((p) => p.productId));
  const catOpts = cats.map((c) => [c.category_id, c.name_bn]);
  const prodFields = [
    { key: 'name_bn', label: 'বাংলা নাম', required: true }, { key: 'name_en', label: 'ইংরেজি নাম' },
    { key: 'category_id', label: 'ক্যাটাগরি', type: 'select', options: catOpts, required: true },
    { key: 'selling_unit', label: 'বিক্রির একক', type: 'select', options: ['PLATE', 'PCS', 'SET', 'GLASS', 'CUP', 'KG', 'ORDER'], default: 'PLATE' },
    { key: 'stock_type', label: 'স্টকের ধরন', type: 'select', options: [['NONE', 'স্টক হিসাব নেই'], ['WEIGHT', 'ওজন (কেজি) — দিনশেষে গুনে'], ['PIECE', 'পিস — বিক্রিতে কমবে']], default: 'NONE' },
    { key: 'kot_station', label: 'KOT কোথায় যাবে', type: 'select', options: [['', 'KOT হবে না']].concat((state.boot.settings['kitchen.stations'] || ['KITCHEN']).map((s) => [s, s])), default: 'KITCHEN' },
    { key: 'is_open_price', label: 'বিক্রির সময় দাম লিখতে হবে', type: 'bool' },
    { key: 'product_code', label: 'শর্ট কোড (খোঁজার জন্য)' }, { key: 'sort_order', label: 'ক্রম', type: 'number' },
    { key: 'status', label: 'অবস্থা', type: 'select', options: [['ACTIVE', 'চালু'], ['INACTIVE', 'বন্ধ']], default: 'ACTIVE' },
  ];
  const editProduct = async (p) => {
    const isNew = !p.product_id;
    const priceIn = el('input', { type: 'number', min: 0, value: isNew ? '' : p.price, step: 'any' });
    const reason = el('input', { placeholder: 'দাম বদলের কারণ' });
    const extra = can('PRICE_EDIT') ? [field('দাম (৳) — বদলালে নতুন দাম এখন থেকে চালু হবে, পুরনো বিল বদলাবে না', priceIn), field('কারণ', reason)] : [];
    const r = await editForm(isNew ? 'নতুন আইটেম' : p.name_bn, p, prodFields, extra);
    if (!r) return;
    try {
      const payload = { product: r };
      if (can('PRICE_EDIT') && priceIn.value !== '' && Number(priceIn.value) !== Number(p.price)) { payload.price = Number(priceIn.value); payload.priceReason = reason.value || 'Price change'; }
      if (!can('MENU_EDIT')) {
        if (payload.price !== undefined) await online('setPrice', { productId: p.product_id, price: payload.price, reason: payload.priceReason });
      } else await online('saveProduct', payload);
      toast('সেভ হয়েছে'); await refreshBoot(); menu(body);
    } catch (e) { toast(errText(e), true); }
  };
  const history = async (p) => {
    if (!ph) ph = await list('PRICE_HISTORY');
    modal(`দামের ইতিহাস · ${p.name_bn}`, () => table([{ key: 'price', label: 'দাম', money: true }, { key: 'branch_id', label: 'শাখা', render: (x) => x.branch_id || 'সব' },
      { key: 'effective_from', label: 'থেকে', render: (x) => timeText(x.effective_from) }, { key: 'effective_to', label: 'পর্যন্ত', render: (x) => (x.effective_to ? timeText(x.effective_to) : 'চালু') },
      { key: 'reason', label: 'কারণ' }], ph.filter((x) => x.product_id === p.product_id).reverse()), { wide: true });
  };
  const toggleSold = async (p) => {
    try { await online('setSoldOut', { productId: p.product_id, soldOut: !soldOut.has(p.product_id) }); await refreshBoot(); toast('হালনাগাদ হয়েছে'); menu(body); } catch (e) { toast(errText(e), true); }
  };
  const toggleListed = async (p) => {
    const br = state.boot.branch.branchId;
    const listed = state.boot.products.some((x) => x.productId === p.product_id);
    try { await online('setListed', { productId: p.product_id, branchId: br, listed: !listed }); await refreshBoot(); toast(listed ? 'এই শাখার মেনু থেকে সরানো হলো' : 'এই শাখার মেনুতে যোগ হলো'); menu(body); } catch (e) { toast(errText(e), true); }
  };
  const editCat = async (c) => {
    const r = await editForm(c.category_id ? c.name_bn : 'নতুন ক্যাটাগরি', c, [{ key: 'name_bn', label: 'বাংলা নাম', required: true }, { key: 'name_en', label: 'ইংরেজি নাম' },
      { key: 'sort_order', label: 'ক্রম', type: 'number' }, { key: 'status', label: 'অবস্থা', type: 'select', options: [['ACTIVE', 'চালু'], ['INACTIVE', 'বন্ধ']], default: 'ACTIVE' }]);
    if (!r) return;
    try { await online('saveCategory', { category: r }); toast('সেভ হয়েছে'); await refreshBoot(); menu(body); } catch (e) { toast(errText(e), true); }
  };
  const listedHere = new Set(state.boot.products.map((p) => p.productId));
  body.replaceChildren(
    el('div', { class: 'toolbar' }, el('h3', {}, 'আইটেম'), can('MENU_EDIT') ? el('button', { class: 'btn', onclick: () => editProduct({ status: 'ACTIVE' }) }, '+ নতুন আইটেম') : null,
      can('MENU_EDIT') ? el('button', { class: 'btn secondary', onclick: () => editCat({ status: 'ACTIVE' }) }, '+ নতুন ক্যাটাগরি') : null),
    table([{ key: 'name_bn', label: 'আইটেম' }, { key: 'cat', label: 'ক্যাটাগরি', render: (p) => catName(p.category_id) },
      { key: 'price', label: 'দাম', money: true }, { key: 'stock_type', label: 'স্টক', render: (p) => ({ NONE: '—', WEIGHT: 'কেজি', PIECE: 'পিস' }[p.stock_type]) },
      { key: 'status', label: 'অবস্থা', render: (p) => (p.status === 'ACTIVE' ? (soldOut.has(p.product_id) ? 'আজ শেষ' : listedHere.has(p.product_id) ? 'চালু' : 'এই শাখায় নেই') : 'বন্ধ') }],
      prods.sort((a, b) => a.sort_order - b.sort_order), { actions: (p) => [
        can('MENU_EDIT') || can('PRICE_EDIT') ? el('button', { class: 'btn secondary small', onclick: () => editProduct(p) }, 'এডিট') : null,
        el('button', { class: 'btn secondary small', onclick: () => history(p) }, 'দাম-ইতিহাস'),
        can('SOLD_OUT') ? el('button', { class: 'btn secondary small', onclick: () => toggleSold(p) }, soldOut.has(p.product_id) ? 'আবার আছে' : 'আজ শেষ') : null,
        can('MENU_EDIT') ? el('button', { class: 'btn secondary small', onclick: () => toggleListed(p) }, listedHere.has(p.product_id) ? 'এই শাখায় বন্ধ' : 'এই শাখায় চালু') : null] }),
    can('MENU_EDIT') ? el('div', {}, el('h3', {}, 'ক্যাটাগরি'), table([{ key: 'name_bn', label: 'নাম' }, { key: 'sort_order', label: 'ক্রম' }, { key: 'status', label: 'অবস্থা' }],
      cats.sort((a, b) => a.sort_order - b.sort_order), { actions: (c) => [el('button', { class: 'btn secondary small', onclick: () => editCat(c) }, 'এডিট')] })) : null);
}

// ---------------------------------------------------------------- branches & locations
async function branches(body) {
  loading(body);
  let br, locs;
  try { [br, locs] = await Promise.all([list('BRANCHES'), list('LOCATIONS')]); } catch (e) { return fail(body, e); }
  const editBranch = async (b) => {
    const r = await editForm(b.branch_id ? b.branch_name : 'নতুন শাখা', b, [
      { key: 'branch_name', label: 'নাম (বিলে ছাপা হবে)', required: true, hint: 'নাম বদলালে পুরনো বিলে পুরনো নামই থাকবে। শাখার আইডি কখনো বদলায় না।' },
      { key: 'branch_code', label: 'কোড (২–৪ অক্ষর, বিল নম্বরের আগে বসে)', required: true }, { key: 'address', label: 'ঠিকানা' }, { key: 'phone', label: 'ফোন' },
      { key: 'opening_date', label: 'চালুর তারিখ', type: 'date' }, { key: 'is_cash_hub', label: 'অন্য শাখার ক্যাশ এখানে জমা হয়', type: 'bool' },
      { key: 'status', label: 'অবস্থা', type: 'select', options: [['ACTIVE', 'চালু'], ['INACTIVE', 'বন্ধ']], default: 'ACTIVE' }]);
    if (!r) return;
    try { await online('saveBranch', { branch: r }); toast('সেভ হয়েছে'); await refreshBoot(); branches(body); } catch (e) { toast(errText(e), true); }
  };
  const editLoc = async (l) => {
    const r = await editForm(l.location_id ? l.location_name : 'নতুন লোকেশন', l, [{ key: 'location_name', label: 'নাম', required: true },
      { key: 'location_type', label: 'ধরন', type: 'select', options: [['CENTRAL_KITCHEN', 'সেন্ট্রাল কিচেন'], ['BRANCH_STORE', 'শাখার স্টোর']], default: 'BRANCH_STORE' },
      { key: 'branch_id', label: 'শাখা', type: 'select', options: [['', '— কোনো শাখা নয় —']].concat(br.map((b) => [b.branch_id, b.branch_name])) },
      { key: 'status', label: 'অবস্থা', type: 'select', options: [['ACTIVE', 'চালু'], ['INACTIVE', 'বন্ধ']], default: 'ACTIVE' }]);
    if (!r) return;
    try { await online('saveLocation', { location: r }); toast('সেভ হয়েছে'); await refreshBoot(); branches(body); } catch (e) { toast(errText(e), true); }
  };
  body.replaceChildren(el('div', { class: 'toolbar' }, el('h3', {}, 'শাখা'), el('button', { class: 'btn', onclick: () => editBranch({ status: 'ACTIVE' }) }, '+ নতুন শাখা')),
    table([{ key: 'branch_id', label: 'আইডি' }, { key: 'branch_code', label: 'কোড' }, { key: 'branch_name', label: 'নাম' }, { key: 'address', label: 'ঠিকানা' }, { key: 'status', label: 'অবস্থা' }],
      br, { actions: (b) => [el('button', { class: 'btn secondary small', onclick: () => editBranch(b) }, 'এডিট')] }),
    el('div', { class: 'toolbar' }, el('h3', {}, 'স্টক লোকেশন'), el('button', { class: 'btn secondary', onclick: () => editLoc({ status: 'ACTIVE' }) }, '+ নতুন লোকেশন')),
    table([{ key: 'location_id', label: 'আইডি' }, { key: 'location_name', label: 'নাম' }, { key: 'location_type', label: 'ধরন' },
      { key: 'branch_id', label: 'শাখা', render: (l) => (br.find((b) => b.branch_id === l.branch_id) || {}).branch_name || '—' }, { key: 'status', label: 'অবস্থা' }],
      locs, { actions: (l) => [el('button', { class: 'btn secondary small', onclick: () => editLoc(l) }, 'এডিট')] }));
}

// ---------------------------------------------------------------- users
async function users(body) {
  loading(body);
  let us, roles, br, locs;
  try { [us, roles, br, locs] = await Promise.all([list('USERS'), list('ROLES'), list('BRANCHES'), list('LOCATIONS')]); } catch (e) { return fail(body, e); }
  const roleName = (id) => (roles.find((r) => r.role_id === id) || {}).role_name || id;
  const scopeText = (u) => (String(u.branch_ids) === 'ALL' ? 'সব শাখা' : String(u.branch_ids || '').split(',').filter(Boolean)
    .map((id) => (br.find((b) => b.branch_id === id) || {}).branch_name || (locs.find((l) => l.location_id === id) || {}).location_name || id).join(', '));
  const edit = async (u) => {
    const isNew = !u.user_id;
    const current = String(u.branch_ids || '').split(',');
    const checks = [['ALL', 'সব শাখা (Head Office)']].concat(br.map((b) => [b.branch_id, b.branch_name]), locs.filter((l) => !l.branch_id).map((l) => [l.location_id, l.location_name]))
      .map(([id, label]) => { const c = el('input', { type: 'checkbox', value: id, checked: current.includes(id) }); return { id, c, node: el('label', { class: 'inline check' }, c, ' ', label) }; });
    const pw = el('input', { type: 'password', autocomplete: 'new-password', placeholder: isNew ? 'কমপক্ষে ৬ অক্ষর' : 'বদলাতে চাইলে লিখুন' });
    const pin = el('input', { type: 'password', inputmode: 'numeric', maxlength: 6, autocomplete: 'new-password', placeholder: '৪–৬ সংখ্যা' });
    const r = await editForm(isNew ? 'নতুন ইউজার' : u.full_name, u, [
      { key: 'full_name', label: 'পুরো নাম (বিলে ছাপা হবে)', required: true }, { key: 'login_name', label: 'লগইন নাম', required: true },
      { key: 'phone', label: 'ফোন' }, { key: 'role_id', label: 'রোল', type: 'select', options: roles.map((x) => [x.role_id, x.role_name]), default: 'ROLE-CASHIER' },
      { key: 'status', label: 'অবস্থা', type: 'select', options: [['ACTIVE', 'চালু'], ['INACTIVE', 'বন্ধ'], ['LOCKED', 'লক']], default: 'ACTIVE', hint: 'লক হলে "চালু" দিলে আনলক হবে' }],
      [field('কোন শাখা/লোকেশনে কাজ করবেন', el('div', { class: 'checks' }, checks.map((x) => x.node)), 'সেন্ট্রাল কিচেনে স্টক এন্ট্রির জন্য সেটাও টিক দিন'),
        field('পাসওয়ার্ড', pw), field('পিন', pin, 'ইন্টারনেট ছাড়া লগইনে পিন লাগে')]);
    if (!r) return;
    const picked = checks.filter((x) => x.c.checked).map((x) => x.id);
    r.branch_ids = picked.includes('ALL') ? 'ALL' : picked.join(',');
    if (!r.branch_ids) return toast('অন্তত একটা শাখা দিন', true);
    if (isNew && pw.value.length < 6) return toast('পাসওয়ার্ড কমপক্ষে ৬ অক্ষর', true);
    try { await online('saveUser', { user: r, password: pw.value || undefined, pin: pin.value || undefined }); toast('সেভ হয়েছে'); await refreshBoot(); users(body); } catch (e) { toast(errText(e), true); }
  };
  body.replaceChildren(el('div', { class: 'toolbar' }, el('h3', {}, 'ইউজার'), el('button', { class: 'btn', onclick: () => edit({ status: 'ACTIVE', role_id: 'ROLE-CASHIER' }) }, '+ নতুন ইউজার')),
    table([{ key: 'full_name', label: 'নাম' }, { key: 'login_name', label: 'লগইন' }, { key: 'role', label: 'রোল', render: (u) => roleName(u.role_id) },
      { key: 'scope', label: 'শাখা', render: scopeText }, { key: 'has_pin', label: 'পিন', render: (u) => (u.has_pin ? '✓' : '—') },
      { key: 'status', label: 'অবস্থা' }, { key: 'last_login_at', label: 'শেষ লগইন', render: (u) => timeText(u.last_login_at) }],
      us, { actions: (u) => [el('button', { class: 'btn secondary small', onclick: () => edit(u) }, 'এডিট')] }));
}

// ---------------------------------------------------------------- role permissions
async function perms(body) {
  loading(body);
  let roles, ps, rp;
  try { [roles, ps, rp] = await Promise.all([list('ROLES'), list('PERMISSIONS'), list('ROLE_PERMISSIONS')]); } catch (e) { return fail(body, e); }
  const cell = (role, code) => {
    const x = rp.find((r) => r.role_id === role.role_id && r.permission_code === code);
    if (role.role_id === 'ROLE-SUPER') return el('td', { class: 'c' }, '✓');
    const text = !x ? '—' : (x.needs_approval === true || x.needs_approval === 'TRUE') ? 'A' : (x.limit_pct !== '' || x.limit_amount !== '') ? `L ${[x.limit_pct !== '' ? x.limit_pct + '%' : '', x.limit_amount !== '' ? '৳' + x.limit_amount : ''].filter(Boolean).join('/')}` : '✓';
    return el('td', { class: 'c click', onclick: () => edit(role, code, x) }, text);
  };
  const edit = async (role, code, x) => {
    const allowed = select([['1', 'হ্যাঁ'], ['0', 'না']], x ? '1' : '0');
    const pct = el('input', { type: 'number', value: x ? x.limit_pct : '', placeholder: 'সীমা নেই' });
    const amt = el('input', { type: 'number', value: x ? x.limit_amount : '', placeholder: 'সীমা নেই' });
    const appr = select([['0', 'না'], ['1', 'হ্যাঁ — ম্যানেজারের পিন লাগবে']], x && (x.needs_approval === true || x.needs_approval === 'TRUE') ? '1' : '0');
    const r = await modal(`${role.role_name} · ${code}`, (close) => el('form', { onsubmit: (e) => { e.preventDefault(); close(true); } },
      el('p', { class: 'hint' }, (ps.find((p) => p.permission_code === code) || {}).description), field('অনুমতি আছে?', allowed),
      field('সর্বোচ্চ % (ডিসকাউন্টের জন্য)', pct), field('সর্বোচ্চ ৳', amt), field('অনুমোদন লাগবে?', appr), el('button', { class: 'btn wide' }, 'সেভ')));
    if (!r) return;
    try { await online('saveRolePermission', { roleId: role.role_id, permissionCode: code, allowed: allowed.value === '1', limitPct: pct.value, limitAmount: amt.value, needsApproval: appr.value === '1' });
      toast('সেভ হয়েছে'); perms(body); } catch (e) { toast(errText(e), true); }
  };
  body.replaceChildren(el('p', { class: 'hint' }, '✓ অনুমতি আছে · L সীমা পর্যন্ত · A ম্যানেজারের অনুমোদন লাগবে · — নেই। ঘরে চাপ দিয়ে বদলান। নিয়ম সার্ভারেও প্রয়োগ হয়।'),
    el('div', { class: 'table-wrap' }, el('table', { class: 'list matrix' },
      el('thead', {}, el('tr', {}, el('th', {}, 'কাজ'), roles.map((r) => el('th', { class: 'c' }, r.role_name)))),
      el('tbody', {}, ps.map((p) => el('tr', {}, el('td', {}, p.description, el('div', { class: 'hint' }, p.permission_code)), roles.map((r) => cell(r, p.permission_code))))))));
}

// ---------------------------------------------------------------- payment methods & expense categories
async function lists(body) {
  loading(body);
  let pm, ec;
  try { [pm, ec] = await Promise.all([list('PAYMENT_METHODS'), list('EXPENSE_CATEGORIES')]); } catch (e) { return fail(body, e); }
  const editPm = async (m) => {
    const r = await editForm(m.method_id ? m.method_name : 'নতুন পেমেন্ট মাধ্যম', m, [{ key: 'method_name', label: 'নাম', required: true },
      { key: 'is_cash', label: 'ক্যাশ ড্রয়ারে যায়', type: 'bool' }, { key: 'needs_reference', label: 'TrxID/রেফারেন্স চাইবে', type: 'bool' },
      { key: 'sort_order', label: 'ক্রম', type: 'number' }, { key: 'status', label: 'অবস্থা', type: 'select', options: [['ACTIVE', 'চালু'], ['INACTIVE', 'বন্ধ']], default: 'ACTIVE' }]);
    if (!r) return;
    try { await online('savePaymentMethod', { method: r }); toast('সেভ হয়েছে'); await refreshBoot(); lists(body); } catch (e) { toast(errText(e), true); }
  };
  const editEc = async (c) => {
    const r = await editForm(c.category_id ? c.category_name : 'নতুন খরচের খাত', c, [{ key: 'category_name', label: 'নাম', required: true },
      { key: 'needs_approval_above', label: 'এর বেশি হলে অনুমোদন লাগবে (৳)', type: 'number' },
      { key: 'status', label: 'অবস্থা', type: 'select', options: [['ACTIVE', 'চালু'], ['INACTIVE', 'বন্ধ']], default: 'ACTIVE' }]);
    if (!r) return;
    try { await online('saveExpenseCategory', { category: r }); toast('সেভ হয়েছে'); await refreshBoot(); lists(body); } catch (e) { toast(errText(e), true); }
  };
  body.replaceChildren(el('div', { class: 'grid2' },
    el('div', {}, el('div', { class: 'toolbar' }, el('h3', {}, 'পেমেন্ট মাধ্যম'), el('button', { class: 'btn secondary', onclick: () => editPm({ status: 'ACTIVE' }) }, '+ নতুন')),
      table([{ key: 'method_name', label: 'নাম' }, { key: 'is_cash', label: 'ক্যাশ', render: (m) => (String(m.is_cash) === 'TRUE' || m.is_cash === true ? '✓' : '') }, { key: 'status', label: 'অবস্থা' }],
        pm, { actions: (m) => [el('button', { class: 'btn secondary small', onclick: () => editPm(m) }, 'এডিট')] })),
    el('div', {}, el('div', { class: 'toolbar' }, el('h3', {}, 'খরচের খাত'), el('button', { class: 'btn secondary', onclick: () => editEc({ status: 'ACTIVE' }) }, '+ নতুন')),
      table([{ key: 'category_name', label: 'নাম' }, { key: 'needs_approval_above', label: 'অনুমোদন লাগবে এর বেশি', money: true }, { key: 'status', label: 'অবস্থা' }],
        ec, { actions: (c) => [el('button', { class: 'btn secondary small', onclick: () => editEc(c) }, 'এডিট')] }))));
}

// ---------------------------------------------------------------- settings
const SETTING_INFO = {
  'vat.enabled': ['VAT চালু', 'bool'], 'vat.rate': ['VAT হার (%)', 'number'], 'vat.mode': ['VAT পদ্ধতি', [['EXCLUSIVE', 'দামের উপরে যোগ'], ['INCLUSIVE', 'দামের মধ্যেই']]],
  'bill.start_number': ['প্রতিদিনের প্রথম বিল নম্বর', 'number'], 'bill.block_size': ['প্রতি ডিভাইসে একবারে কতটা বিল নম্বর', 'number'],
  'business_day.cutoff': ['ব্যবসার দিন শেষ হয় (HH:MM)', 'text'], 'delivery.default_charge': ['ডেলিভারি চার্জ (৳)', 'number'],
  'customer_due.enabled': ['বাকিতে বিক্রি চালু', 'bool'], 'stock.variance_alert_pct': ['স্টক পার্থক্যে সতর্কতা (%)', 'number'],
  'receipt.footer': ['রিসিটের শেষ লাইন', 'text'], 'receipt.show_logo': ['রিসিটে লোগো', 'bool'], 'cash.opening_balance': ['প্রথম দিনের শুরুর ক্যাশ (৳)', 'number'],
  'order.required_fields': ['অর্ডারে বাধ্যতামূলক তথ্য (JSON)', 'json'], 'kitchen.stations': ['কিচেন স্টেশন (JSON)', 'json'], 'session.hours': ['লগইন কত ঘণ্টা থাকবে', 'number'],
  'discount.base': ['ডিসকাউন্ট VAT-এর আগে/পরে', [['BEFORE_VAT', 'VAT-এর আগে']]],
};

async function settings(body) {
  const br = select([['', 'সব শাখা']].concat(state.boot.branches.map((b) => [b.branchId, b.branchName])), '');
  const out = el('div');
  body.replaceChildren(el('div', { class: 'toolbar' }, field('কোন শাখার জন্য', br)), out);
  const load = async () => {
    loading(out);
    let s;
    try { s = await online('getSettings', { branchId: br.value }); } catch (e) { return fail(out, e); }
    const rows = Object.keys(SETTING_INFO).map((k) => ({ key: k, label: SETTING_INFO[k][0], value: s.settings[k] }));
    out.replaceChildren(el('p', { class: 'hint' }, 'প্রতিটা বদল নতুন তারিখ থেকে চালু হয়; আগের বিল ও হিসাব বদলায় না।'),
      table([{ key: 'label', label: 'সেটিং' }, { key: 'value', label: 'এখনকার মান', render: (r) => (typeof r.value === 'object' ? JSON.stringify(r.value) : String(r.value)) }],
        rows, { actions: (r) => [el('button', { class: 'btn secondary small', onclick: () => edit(r) }, 'বদলান')] }));
  };
  const edit = async (r) => {
    const kind = SETTING_INFO[r.key][1];
    const inp = kind === 'bool' ? select([['true', 'হ্যাঁ'], ['false', 'না']], String(r.value)) : Array.isArray(kind) ? select(kind, r.value)
      : kind === 'json' ? el('textarea', { rows: 4 }, JSON.stringify(r.value)) : el('input', { type: kind === 'number' ? 'number' : 'text', value: r.value, step: 'any' });
    const from = el('input', { type: 'date', value: new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10) });
    const note = el('input', { placeholder: 'কেন বদলাচ্ছেন' });
    const ok = await modal(r.label, (close) => el('form', { onsubmit: (e) => { e.preventDefault(); close(true); } },
      field('নতুন মান', inp), field('কবে থেকে চালু', from), field('নোট', note), el('button', { class: 'btn wide' }, 'সেভ')));
    if (!ok) return;
    let value = inp.value;
    try {
      if (kind === 'bool') value = value === 'true'; else if (kind === 'number') value = Number(value); else if (kind === 'json') value = JSON.parse(value);
    } catch (e) { return toast('JSON ঠিক নেই', true); }
    try { await online('saveSetting', { key: r.key, value, branchId: br.value, effectiveFrom: from.value, note: note.value }); toast('সেভ হয়েছে'); await refreshBoot(); load(); } catch (e) { toast(errText(e), true); }
  };
  br.addEventListener('change', load);
  load();
}

// ---------------------------------------------------------------- devices & sync monitor
async function devices(body) {
  loading(body);
  let m;
  try { m = can('SYNC_MONITOR') ? await online('syncMonitor', {}) : { devices: (await list('DEVICES')).map((d) => ({ deviceId: d.device_id, name: d.device_name, branch: d.branch_id, status: d.status, lastSeenAt: d.last_seen_at })), rejected: [], errors: [] }; } catch (e) { return fail(body, e); }
  const setStatus = async (d, s) => { try { await online('setDeviceStatus', { deviceId: d.deviceId, status: s }); toast('হালনাগাদ হয়েছে'); devices(body); } catch (e) { toast(errText(e), true); } };
  body.replaceChildren(el('h3', {}, 'ডিভাইস'),
    table([{ key: 'name', label: 'ডিভাইস' }, { key: 'branch', label: 'শাখা' }, { key: 'deviceNo', label: 'নং' }, { key: 'status', label: 'অবস্থা' },
      { key: 'lastSeenAt', label: 'শেষ যোগাযোগ', render: (d) => timeText(d.lastSeenAt) }, { key: 'appVersion', label: 'ভার্সন' }],
      m.devices, { actions: (d) => can('ADMIN_BRANCHES') ? [d.status === 'ACTIVE' ? el('button', { class: 'btn danger small', onclick: () => setStatus(d, 'BLOCKED') }, 'ব্লক') : el('button', { class: 'btn small', onclick: () => setStatus(d, 'ACTIVE') }, 'চালু')] : [] }),
    el('h3', {}, 'সার্ভার যেসব রেকর্ড নেয়নি'),
    el('p', { class: 'hint' }, 'যে ডিভাইসের রেকর্ড, সেই ডিভাইসের "সিঙ্ক" স্ক্রিন থেকে ঠিক করে আবার পাঠাতে হবে।'),
    table([{ key: 'received_at', label: 'কখন', render: (r) => timeText(r.received_at) }, { key: 'device_id', label: 'ডিভাইস' }, { key: 'record_type', label: 'ধরন' },
      { key: 'result', label: 'ফল' }, { key: 'message', label: 'কারণ' }], m.rejected, { empty: 'নেই' }),
    el('h3', {}, 'সার্ভারের ত্রুটি'),
    table([{ key: 'at', label: 'কখন', render: (r) => timeText(r.at) }, { key: 'action', label: 'কাজ' }, { key: 'code', label: 'কোড' }, { key: 'message', label: 'বার্তা' }], m.errors, { empty: 'নেই' }));
}

async function audit(body) {
  loading(body);
  try {
    const rows = await list('AUDIT_LOG');
    body.replaceChildren(table([{ key: 'at', label: 'কখন', render: (r) => timeText(r.at) }, { key: 'user_id', label: 'কে' }, { key: 'action', label: 'কাজ' },
      { key: 'entity', label: 'কী' }, { key: 'entity_id', label: 'আইডি' },
      { key: 'after', label: 'বিস্তারিত', render: (r) => [r.before ? 'আগে: ' + String(r.before).slice(0, 120) : '', r.after ? 'পরে: ' + String(r.after).slice(0, 160) : ''].filter(Boolean).join(' · ') }],
      rows.slice(0, 500), { empty: 'নেই' }));
  } catch (e) { fail(body, e); }
}
