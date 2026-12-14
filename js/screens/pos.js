// POS billing. Built for speed: tap items, tap Cash (or Enter), the bill is saved, printed and queued.
import * as db from '../db.js';
import * as sync from '../sync.js';
import { state, setting, bdate, can, withinLimit, methods, cashMethodId, methodById } from '../state.js';
import { takeNext, nextKotNo, ensureBlocks } from '../billno.js';
import { calcSale, round2 } from '../calc.js';
import { printSale, printKot } from '../print/printers.js';
import { el, taka, uuidv7, nowIso } from '../util.js';
import { toast, modal, approval, field, prompt, confirmBox } from '../ui.js';

export const ORDER_TYPES = [{ id: 'DINE_IN', bn: 'ডাইন-ইন' }, { id: 'TAKEAWAY', bn: 'টেকঅ্যাওয়ে' }, { id: 'DELIVERY', bn: 'ডেলিভারি' }];
export const orderTypeBn = (id) => (ORDER_TYPES.find((o) => o.id === id) || {}).bn || id;

let cart = newCart();
let view = { cat: null, search: '' };

function newCart(orderType = 'TAKEAWAY') {
  return { orderType, tableNo: '', customer: { name: '', phone: '', address: '' }, deliveryCharge: 0, items: [],
           discountType: '', discountValue: 0, discountApprovedBy: '', note: '' };
}

function vatInfo() {
  return { vatEnabled: !!setting('vat.enabled'), vatRate: Number(setting('vat.rate') || 0), vatMode: setting('vat.mode') || 'EXCLUSIVE' };
}

export function totals(c = cart) {
  return calcSale({ ...c, ...vatInfo(), deliveryCharge: c.orderType === 'DELIVERY' ? c.deliveryCharge : 0 });
}

export function receiptHeader() {
  return { address: state.boot.branch.address, phone: state.boot.branch.phone, footer: setting('receipt.footer'),
           showLogo: setting('receipt.show_logo') !== false };
}

export function showPos(box) {
  const cats = state.boot.categories.filter((c) => state.boot.products.some((p) => p.categoryId === c.categoryId));
  if (!view.cat || !cats.some((c) => c.categoryId === view.cat)) view.cat = cats[0] && cats[0].categoryId;
  const search = el('input', { placeholder: 'খুঁজুন… (F1)', value: view.search, id: 'search', type: 'search' });
  const catBar = el('div', { class: 'cats' });
  const grid = el('div', { class: 'grid' });
  const side = el('div', { class: 'cart' });
  box.append(el('div', { class: 'pos' }, el('section', { class: 'menu' }, search, catBar, grid), side));

  const drawGrid = () => {
    const q = view.search.trim().toLowerCase();
    const items = state.boot.products.filter((p) => (q ? (p.nameBn + ' ' + p.nameEn + ' ' + (p.code || '')).toLowerCase().includes(q) : p.categoryId === view.cat));
    grid.replaceChildren(...items.map((p) => el('button', { class: 'item' + (p.soldOut ? ' out' : ''), disabled: p.soldOut,
      onclick: () => addItem(p) }, el('span', {}, p.nameBn), el('span', { class: 'p' }, p.soldOut ? 'শেষ' : (p.isOpenPrice ? 'দাম লিখুন' : taka(p.price))))));
    if (!items.length) grid.append(el('div', { class: 'empty' }, q ? 'কিছু পাওয়া যায়নি' : 'এই ক্যাটাগরিতে আইটেম নেই'));
    catBar.replaceChildren(...cats.map((c) => el('button', { class: c.categoryId === view.cat && !q ? 'on' : '',
      onclick: () => { view.cat = c.categoryId; view.search = ''; search.value = ''; drawGrid(); } }, c.nameBn)));
  };
  search.addEventListener('input', () => { view.search = search.value; drawGrid(); });

  async function addItem(p) {
    let price = p.price;
    if (p.isOpenPrice) {
      const v = await prompt(p.nameBn, { label: 'দাম (৳)', type: 'number' });
      if (!v || !(Number(v) > 0)) return;
      price = Number(v);
    }
    const line = cart.items.find((l) => l.productId === p.productId && l.unitPrice === price && !l.note && !l.lineDiscount);
    if (line) line.qty += 1;
    else cart.items.push({ key: uuidv7(), productId: p.productId, name: p.nameBn, categoryId: p.categoryId, unit: p.sellingUnit,
      unitPrice: price, priceId: p.priceId, qty: 1, lineDiscount: 0, note: '', kotStation: p.kotStation });
    drawCart();
  }

  function drawCart() {
    const t = totals();
    const pending = el('span', { class: 'hint', id: 'holdCount' });
    db.all('holds').then((h) => { pending.textContent = h.length ? `(${h.length})` : ''; });
    const lines = cart.items.length ? cart.items.map((l, i) => el('div', { class: 'line' },
      el('button', { class: 'lname', onclick: () => editLine(l) }, l.name,
        el('div', { class: 'hint' }, taka(l.unitPrice) + (l.lineDiscount ? ` · ছাড় ${taka(l.lineDiscount)}` : '') + (l.note ? ` · ${l.note}` : ''))),
      el('div', { class: 'q' },
        el('button', { 'aria-label': 'কমান', onclick: () => { l.qty -= 1; if (l.qty <= 0) cart.items.splice(i, 1); drawCart(); } }, '−'),
        el('span', {}, l.qty),
        el('button', { 'aria-label': 'বাড়ান', onclick: () => { l.qty += 1; drawCart(); } }, '+')),
      el('div', { class: 'amt' }, taka(t.lines[i].base))))
      : [el('div', { class: 'empty' }, 'আইটেম বাছাই করুন')];

    const ctxRow = [];
    if (cart.orderType === 'DINE_IN') {
      const tb = el('input', { placeholder: 'টেবিল নং', value: cart.tableNo, class: 'small-in', id: 'tableNo' });
      tb.addEventListener('change', () => { cart.tableNo = tb.value.trim(); });
      ctxRow.push(tb);
    }
    if (cart.orderType === 'DELIVERY') {
      ctxRow.push(el('button', { class: 'btn secondary small', onclick: editCustomer },
        cart.customer.name ? `👤 ${cart.customer.name}` : '👤 কাস্টমার তথ্য'));
      const dc = el('input', { type: 'number', min: 0, value: cart.deliveryCharge, class: 'small-in', title: 'ডেলিভারি চার্জ', id: 'deliveryCharge' });
      dc.addEventListener('change', () => { cart.deliveryCharge = Math.max(0, Number(dc.value) || 0); drawCart(); });
      ctxRow.push(el('label', { class: 'inline' }, 'চার্জ ', dc));
    } else if (cart.orderType !== 'DELIVERY') {
      ctxRow.push(el('button', { class: 'btn secondary small', onclick: editCustomer }, cart.customer.name || cart.customer.phone ? `👤 ${cart.customer.name || cart.customer.phone}` : '👤 কাস্টমার (ঐচ্ছিক)'));
    }

    const tendered = el('input', { type: 'number', min: 0, placeholder: 'গ্রহণ ৳', id: 'tendered', inputmode: 'decimal' });
    const change = el('span', { class: 'change' });
    tendered.addEventListener('input', () => {
      const c = Number(tendered.value) - t.net;
      change.textContent = tendered.value ? (c >= 0 ? `ফেরত ${taka(c)}` : `আরও ${taka(-c)}`) : '';
    });
    const empty = !cart.items.length;
    const others = methods().filter((m) => !m.isCash);
    side.replaceChildren(
      el('div', { class: 'otype' }, ORDER_TYPES.map((o) => el('button', { class: cart.orderType === o.id ? 'on' : '',
        onclick: () => { cart.orderType = o.id; if (o.id === 'DELIVERY' && !cart.deliveryCharge) cart.deliveryCharge = Number(setting('delivery.default_charge') || 0); drawCart(); } }, o.bn))),
      ctxRow.length ? el('div', { class: 'ctxrow' }, ctxRow) : null,
      el('div', { class: 'lines' }, lines),
      el('div', { class: 'totals' },
        el('div', { class: 'row' }, el('span', {}, 'মোট'), el('span', {}, taka(t.gross))),
        t.discountTotal ? el('div', { class: 'row' }, el('span', {}, 'ডিসকাউন্ট'), el('span', {}, '-' + taka(t.discountTotal))) : null,
        t.delivery ? el('div', { class: 'row' }, el('span', {}, 'ডেলিভারি চার্জ'), el('span', {}, taka(t.delivery))) : null,
        t.vatAmount ? el('div', { class: 'row' }, el('span', {}, `VAT ${vatInfo().vatRate}%`), el('span', {}, taka(t.vatAmount))) : null,
        el('div', { class: 'row grand' }, el('span', {}, 'সর্বমোট'), el('span', { id: 'net' }, taka(t.net))),
        el('div', { class: 'row' }, tendered, change)),
      el('div', { class: 'tools' },
        el('button', { disabled: empty || !can('SALE_DISCOUNT') && !can('DISCOUNT_APPROVE'), onclick: editDiscount }, 'ডিসকাউন্ট'),
        el('button', { disabled: empty, onclick: hold }, 'হোল্ড'),
        el('button', { onclick: resume }, 'হোল্ড তালিকা ', pending),
        el('button', { disabled: empty, onclick: async () => { if (await confirmBox('অর্ডারটা মুছে ফেলবেন?')) { cart = newCart(cart.orderType); drawCart(); } } }, 'মুছুন')),
      el('div', { class: 'pay' },
        el('button', { class: 'cash', disabled: empty, id: 'payCash', onclick: () => payCash(Number(tendered.value) || 0) }, `ক্যাশ ${taka(t.net)} — প্রিন্ট`),
        others.slice(0, 3).map((m) => el('button', { disabled: empty, onclick: () => payOther(m) }, m.name)),
        el('button', { disabled: empty, onclick: splitPay }, 'স্প্লিট / অন্যান্য')));
  }

  function editLine(l) {
    modal(l.name, (close) => {
      const qty = el('input', { type: 'number', min: 0, step: 'any', value: l.qty });
      const disc = el('input', { type: 'number', min: 0, value: l.lineDiscount || '' });
      const note = el('input', { value: l.note, placeholder: 'যেমন: ঝাল কম' });
      return el('form', { onsubmit: (e) => {
        e.preventDefault();
        const q = Number(qty.value);
        const d = Math.min(Math.max(0, Number(disc.value) || 0), q * l.unitPrice);
        if (q <= 0) cart.items = cart.items.filter((x) => x !== l);
        else Object.assign(l, { qty: q, lineDiscount: round2(d), note: note.value.trim() });
        close(); drawCart();
      } }, field('পরিমাণ', qty), field('এই আইটেমে ছাড় (৳)', disc), field('কিচেনের জন্য নোট', note),
      el('div', { class: 'row-btns' }, el('button', { type: 'button', class: 'btn secondary', onclick: () => { cart.items = cart.items.filter((x) => x !== l); close(); drawCart(); } }, 'বাদ দিন'),
        el('button', { class: 'btn' }, 'ঠিক আছে')));
    });
  }

  function editCustomer() {
    modal('কাস্টমার', (close) => {
      const n = el('input', { value: cart.customer.name, id: 'custName' });
      const p = el('input', { value: cart.customer.phone, inputmode: 'tel', id: 'custPhone' });
      const a = el('textarea', { rows: 2, id: 'custAddr' }, cart.customer.address);
      return el('form', { onsubmit: (e) => { e.preventDefault(); cart.customer = { name: n.value.trim(), phone: p.value.trim(), address: a.value.trim() }; close(); drawCart(); } },
        field('নাম', n), field('ফোন (ঐচ্ছিক)', p), field('ঠিকানা', a), el('button', { class: 'btn wide' }, 'সেভ'));
    });
  }

  function editDiscount() {
    modal('বিলে ডিসকাউন্ট', (close) => {
      const type = el('select', {}, el('option', { value: 'AMT', selected: cart.discountType !== 'PCT' }, 'টাকা (৳)'), el('option', { value: 'PCT', selected: cart.discountType === 'PCT' }, 'শতাংশ (%)'));
      const val = el('input', { type: 'number', min: 0, value: cart.discountValue || '', id: 'discValue' });
      const p = state.user.perms.SALE_DISCOUNT;
      const lim = p ? [p.limitPct != null ? p.limitPct + '%' : '', p.limitAmount != null ? '৳' + p.limitAmount : ''].filter(Boolean).join(' বা ') : '';
      return el('form', { onsubmit: async (e) => {
        e.preventDefault();
        const v = Math.max(0, Number(val.value) || 0);
        cart.discountType = v ? type.value : ''; cart.discountValue = v; cart.discountApprovedBy = '';
        close();
        await ensureDiscountApproval();
        drawCart();
      } }, field('ধরন', type), field('পরিমাণ', val), lim ? el('p', { class: 'hint' }, `আপনার সীমা: ${lim}। বেশি হলে ম্যানেজারের পিন লাগবে।`) : null,
      el('button', { class: 'btn wide' }, 'প্রয়োগ'));
    });
  }

  /** True if discounts are within the cashier's limit or approved by someone allowed. */
  async function ensureDiscountApproval() {
    const t = totals();
    if (!t.discountTotal) { cart.discountApprovedBy = ''; return true; }
    const pct = t.gross ? t.discountTotal / t.gross * 100 : 0;
    if (withinLimit('SALE_DISCOUNT', pct, t.discountTotal)) return true;
    const ap = cart.discountApprovedBy && state.boot.users.find((u) => u.userId === cart.discountApprovedBy);
    if (ap && withinLimit('DISCOUNT_APPROVE', pct, t.discountTotal, ap)) return true;
    const id = await approval(`ডিসকাউন্ট ${taka(t.discountTotal)} অনুমোদন`, 'DISCOUNT_APPROVE', pct, t.discountTotal);
    if (!id) { toast('অনুমোদন ছাড়া এই ডিসকাউন্ট দেওয়া যাবে না', true); cart.discountType = ''; cart.discountValue = 0; cart.items.forEach((l) => { l.lineDiscount = 0; }); return false; }
    cart.discountApprovedBy = id;
    return true;
  }

  async function hold() {
    const label = cart.tableNo ? `টেবিল ${cart.tableNo}` : (cart.customer.name || `${cart.items.length} আইটেম`);
    await db.put('holds', { id: uuidv7(), createdAt: nowIso(), label, cart: JSON.parse(JSON.stringify(cart)) });
    cart = newCart(cart.orderType);
    toast('হোল্ড করা হয়েছে');
    drawCart();
  }

  async function resume() {
    const list = (await db.all('holds')).sort((a, b) => (a.id < b.id ? -1 : 1));
    if (!list.length) return toast('কোনো হোল্ড নেই');
    const pick = await modal('হোল্ড করা অর্ডার', (close) => list.map((h) => {
      const t = totals(h.cart);
      return el('div', { class: 'hold-row' }, el('button', { class: 'btn secondary', onclick: () => close(h) }, `${h.label} · ${taka(t.net)} · ${h.createdAt.slice(11, 16)}`),
        el('button', { class: 'btn danger small', onclick: async () => { await db.del('holds', h.id); close(null); toast('মুছে ফেলা হয়েছে'); drawCart(); } }, 'মুছুন'));
    }));
    if (!pick) return;
    if (cart.items.length) await hold();
    cart = pick.cart;
    await db.del('holds', pick.id);
    drawCart();
  }

  async function payCash(tendered) {
    const t = totals();
    if (tendered && tendered < t.net) return toast('গ্রহণকৃত টাকা কম', true);
    const tnd = tendered || t.net;
    return complete([{ methodId: cashMethodId(), amount: t.net, tendered: tnd, change: round2(tnd - t.net) }]);
  }

  async function payOther(m) {
    const t = totals();
    let ref = '';
    if (m.needsReference) {
      ref = await prompt(`${m.name} – ট্রানজেকশন নম্বর`, { label: 'TrxID / শেষ ৪ সংখ্যা', required: false });
      if (ref === null) return;
    }
    return complete([{ methodId: m.methodId, amount: t.net, reference: ref || '' }]);
  }

  async function splitPay() {
    const t = totals();
    const dueOn = !!setting('customer_due.enabled') && (can('CUSTOMER_DUE'));
    const result = await modal(`পেমেন্ট · ${taka(t.net)}`, (close) => {
      const rows = methods().map((m) => ({ m, amt: el('input', { type: 'number', min: 0, placeholder: '0', 'data-method': m.methodId }),
        ref: m.needsReference ? el('input', { placeholder: 'TrxID' }) : null }));
      const left = el('div', { class: 'row grand' });
      const upd = () => {
        const paid = rows.reduce((n, r) => n + (Number(r.amt.value) || 0), 0);
        const rem = round2(t.net - paid);
        left.textContent = rem > 0 ? `বাকি আছে ${taka(rem)}` : rem < 0 ? `বেশি ${taka(-rem)}` : 'ঠিক আছে';
      };
      rows.forEach((r) => r.amt.addEventListener('input', upd));
      upd();
      return el('form', { onsubmit: (e) => {
        e.preventDefault();
        const pays = rows.filter((r) => Number(r.amt.value) > 0).map((r) => ({ methodId: r.m.methodId, amount: round2(r.amt.value), reference: r.ref ? r.ref.value.trim() : '' }));
        const paid = round2(pays.reduce((n, p) => n + p.amount, 0));
        const cashPay = pays.find((p) => p.methodId === cashMethodId());
        if (paid > t.net + 0.009) {
          // Extra cash is change; extra on other methods is an error.
          const extra = round2(paid - t.net);
          if (!cashPay || cashPay.amount < extra) return toast('বেশি টাকা লেখা হয়েছে', true);
          cashPay.tendered = cashPay.amount; cashPay.change = extra; cashPay.amount = round2(cashPay.amount - extra);
        }
        if (paid < t.net - 0.009 && !dueOn) return toast('পুরো টাকা নিতে হবে (বাকি বিক্রি বন্ধ আছে)', true);
        close(pays);
      } }, rows.map((r) => el('div', { class: 'payrow' }, el('span', {}, r.m.name), r.amt, r.ref)), left,
      dueOn ? el('p', { class: 'hint' }, 'কম নিলে বাকিটা কাস্টমারের নামে বাকি থাকবে (ফোন নম্বর লাগবে)।') : null,
      el('button', { class: 'btn wide' }, 'বিল সম্পন্ন করুন'));
    }, { wide: true });
    if (result) complete(result);
  }

  async function complete(payments) {
    if (!cart.items.length) return;
    const required = ((setting('order.required_fields') || {})[cart.orderType]) || [];
    const missing = required.filter((f) => !String(cart.customer[f.replace('customer_', '')] || '').trim());
    if (missing.length) { toast('ডেলিভারির জন্য কাস্টমারের নাম ও ঠিকানা দিন', true); editCustomer(); return; }
    if (!(await ensureDiscountApproval())) { drawCart(); return; }
    const t = totals();
    const paid = round2(payments.reduce((n, p) => n + p.amount, 0));
    const due = round2(t.net - paid);
    let dueApprovedBy = '';
    if (due > 0) {
      if (!cart.customer.phone) { toast('বাকি বিক্রিতে কাস্টমারের ফোন লাগবে', true); editCustomer(); return; }
      if (!withinLimit('CUSTOMER_DUE', 0, 0)) {
        dueApprovedBy = await approval('বাকি বিক্রি অনুমোদন', 'CUSTOMER_DUE');
        if (!dueApprovedBy) return;
      }
    }
    const date = bdate();
    let billNo;
    try { billNo = await takeNext(date); } catch (e) {
      if (navigator.onLine) ensureBlocks(date).catch(() => {});
      return toast('এই ডিভাইসে আজকের বিল নম্বর শেষ। ইন্টারনেটে যুক্ত হয়ে আবার চেষ্টা করুন।', true, 7000);
    }
    const b = state.boot;
    const uuid = uuidv7();
    const createdAt = nowIso();
    const items = cart.items.map((l, i) => ({ saleItemId: uuidv7(), productId: l.productId, name: l.name, categoryId: l.categoryId,
      qty: l.qty, unit: l.unit, unitPrice: l.unitPrice, priceId: l.priceId, lineDiscount: l.lineDiscount || 0, note: l.note,
      billDiscountShare: t.lines[i].billDiscountShare, vatAmount: t.lines[i].vatAmount, lineTotal: t.lines[i].lineTotal, kotStation: l.kotStation }));
    const stations = [...new Set(items.filter((i) => i.kotStation).map((i) => i.kotStation))];
    const kots = [];
    for (const st of stations) {
      kots.push({ kotId: uuidv7(), kotNo: await nextKotNo(date, b.device.deviceNo), station: st,
        items: items.filter((i) => i.kotStation === st).map((i) => ({ kotItemId: uuidv7(), saleItemId: i.saleItemId, name: i.name, qty: i.qty, note: i.note })) });
    }
    const vat = vatInfo();
    const data = {
      uuid, saleId: uuid, branchId: b.branch.branchId, branchName: b.branch.branchName, branchCode: b.branch.branchCode,
      businessDate: date, billNo, billLabel: `${b.branch.branchCode}-${billNo}`, deviceId: b.device.deviceId,
      cashierId: state.user.userId, cashierName: state.user.fullName, orderType: cart.orderType, orderTypeBn: orderTypeBn(cart.orderType),
      tableNo: cart.tableNo, customer: cart.customer, items, gross: t.gross, itemDiscount: t.itemDiscount, billDiscount: t.billDiscount,
      discountType: cart.discountType, discountValue: cart.discountValue, discountApprovedBy: cart.discountApprovedBy,
      deliveryCharge: t.delivery, ...vat, vatAmount: t.vatAmount, rounding: t.rounding, net: t.net,
      payments: payments.map((p) => ({ paymentId: uuidv7(), methodId: p.methodId, methodBn: (methodById(p.methodId) || {}).name, amount: p.amount,
        tendered: p.tendered, change: p.change || 0, reference: p.reference || '' })),
      paid, due: Math.max(0, due), dueApprovedBy, note: cart.note, createdAt, kots,
    };
    await sync.save('SALE', data, date);           // 1. saved permanently
    const orderType = cart.orderType;
    cart = newCart(orderType);
    drawCart();
    toast(`বিল ${data.billLabel} সেভ হয়েছে`);
    try { await printSale(data, { header: receiptHeader() }); } catch (e) { toast('রিসিট প্রিন্ট হয়নি: ' + e.message + ' — বিল সেভ আছে, "বিল" থেকে রিপ্রিন্ট করুন', true, 8000); }
    for (const k of kots) {
      try { await printKot({ ...k, billLabel: data.billLabel, orderTypeBn: data.orderTypeBn, tableNo: data.tableNo, createdAt }); } catch (e) { toast('KOT প্রিন্ট হয়নি: ' + e.message, true, 6000); }
    }
    search.focus();
  }

  document.onkeydown = (e) => {
    if (!box.isConnected || document.querySelector('.modal-back')) return;
    if (e.key === 'F1') { e.preventDefault(); search.focus(); search.select(); }
    if (e.key === 'F8' && cart.items.length) { e.preventDefault(); hold(); }
    if (e.key === 'Enter' && cart.items.length && document.activeElement !== search && !['tableNo', 'deliveryCharge'].includes(document.activeElement.id)) {
      e.preventDefault();
      payCash(Number((document.getElementById('tendered') || {}).value) || 0);
    }
    if (e.key === 'Enter' && document.activeElement === search) {
      const first = grid.querySelector('.item:not([disabled])');
      if (first) { e.preventDefault(); first.click(); search.select(); }
    }
  };
  drawGrid();
  drawCart();
}
