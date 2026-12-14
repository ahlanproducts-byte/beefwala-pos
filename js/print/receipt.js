// Draws a receipt onto a canvas, so Bangla prints correctly on any thermal printer
// (the printer receives a picture, not text it would have to know how to shape).
import { taka, timeText as dhakaTimeText } from '../util.js';

const FONT = '"Noto Sans Bengali", sans-serif';
let logoPromise;

/** The Beefwala logo as solid black on transparent, for thermal paper. */
function blackLogo() {
  if (logoPromise) return logoPromise;
  logoPromise = new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth || 452;
      c.height = img.naturalHeight || 363;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0, c.width, c.height);
      g.globalCompositeOperation = 'source-in';
      g.fillStyle = '#000';
      g.fillRect(0, 0, c.width, c.height);
      resolve(c);
    };
    img.onerror = () => resolve(null);
    img.src = new URL('../../assets/logo/beefwala-logo-white.svg', import.meta.url).href;
  });
  return logoPromise;
}

export async function ensureFonts() {
  if (!document.fonts) return;
  await Promise.all([
    document.fonts.load(`400 20px ${FONT}`, 'বিফওয়ালা ৳0'),
    document.fonts.load(`700 20px ${FONT}`, 'বিফওয়ালা ৳0'),
  ]);
}

/**
 * @param sale  the saved sale record's data
 * @param width printable dots: 384 for 58 mm paper, 576 for 80 mm (203 dpi)
 */
export async function renderReceipt(sale, { width = 384, reprint = false, header = {} } = {}) {
  await ensureFonts();
  const logo = await blackLogo();
  const s = width / 384;                  // scale everything from the 58 mm design
  const pad = Math.round(4 * s);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = 3000;
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, width, canvas.height);
  g.fillStyle = '#000';
  g.textBaseline = 'alphabetic';
  let y = 0;

  const font = (px, bold) => { g.font = `${bold ? 700 : 400} ${Math.round(px * s)}px ${FONT}`; };
  const line = (text, { px = 20, bold = false, align = 'left', gap = 6 } = {}) => {
    font(px, bold);
    y += Math.round(px * s);
    const x = align === 'center' ? width / 2 : align === 'right' ? width - pad : pad;
    g.textAlign = align;
    g.fillText(text, x, y);
    y += Math.round(gap * s);
  };
  const pair = (left, right, { px = 20, bold = false } = {}) => {
    font(px, bold);
    y += Math.round(px * s);
    g.textAlign = 'left'; g.fillText(left, pad, y);
    g.textAlign = 'right'; g.fillText(right, width - pad, y);
    y += Math.round(6 * s);
  };
  const rule = () => {
    y += Math.round(4 * s);
    g.fillRect(pad, y, width - 2 * pad, Math.max(1, Math.round(2 * s)));
    y += Math.round(8 * s);
  };
  const wrap = (text, maxW) => {
    const words = String(text).split(' ');
    const out = [];
    let cur = '';
    words.forEach((w) => {
      const t = cur ? cur + ' ' + w : w;
      if (g.measureText(t).width > maxW && cur) { out.push(cur); cur = w; } else cur = t;
    });
    if (cur) out.push(cur);
    return out;
  };

  if (logo && header.showLogo !== false) {
    const lw = Math.round(width * 0.55);
    const lh = Math.round(lw * logo.height / logo.width);
    y += Math.round(6 * s);
    g.drawImage(logo, (width - lw) / 2, y, lw, lh);
    y += lh + Math.round(6 * s);
  } else {
    line('BEEFWALA', { px: 30, bold: true, align: 'center' });
  }
  line(sale.branchName, { px: 22, bold: true, align: 'center' });
  if (header.address) line(header.address, { px: 17, align: 'center' });
  if (header.phone) line(header.phone, { px: 17, align: 'center' });
  if (reprint) line('*** REPRINT ***', { px: 20, bold: true, align: 'center' });
  rule();
  pair(`বিল নং: ${sale.billLabel}`, sale.orderTypeBn, { px: 22, bold: true });
  pair(dhakaTimeText(sale.createdAt), `ক্যাশিয়ার: ${sale.cashierName}`, { px: 16 });
  if (sale.tableNo) line(`টেবিল: ${sale.tableNo}`, { px: 18 });
  const cust = sale.customer || {};
  if (cust.name || cust.phone) line([cust.name, cust.phone].filter(Boolean).join(' · '), { px: 17 });
  if (cust.address) { font(16, false); wrap(cust.address, width - 2 * pad).forEach((t) => line(t, { px: 16, gap: 2 })); }
  rule();

  // Items: name (wrapped) on the left, amount on the right; qty x price below.
  const amountW = Math.round(110 * s);
  sale.items.forEach((it) => {
    font(20, false);
    const nameLines = wrap(it.name, width - 2 * pad - amountW);
    nameLines.forEach((nl, i) => {
      y += Math.round(20 * s);
      g.textAlign = 'left'; g.fillText(nl, pad, y);
      if (i === 0) { g.textAlign = 'right'; g.fillText(taka(it.lineTotal), width - pad, y); }
      y += Math.round(4 * s);
    });
    line(`  ${it.qty} × ${taka(it.unitPrice)}${Number(it.lineDiscount) ? '  (ছাড় ' + taka(it.lineDiscount) + ')' : ''}`, { px: 16, gap: 6 });
  });
  rule();
  pair('মোট', taka(sale.gross), { px: 20 });
  const disc = Number(sale.itemDiscount || 0) + Number(sale.billDiscount || 0) + Number(sale.discount || 0);
  if (disc) pair('ডিসকাউন্ট', '-' + taka(disc), { px: 20 });
  if (Number(sale.deliveryCharge)) pair('ডেলিভারি চার্জ', taka(sale.deliveryCharge), { px: 20 });
  if (Number(sale.vatAmount)) pair(`VAT ${sale.vatRate}%${sale.vatMode === 'INCLUSIVE' ? ' (দামের মধ্যে)' : ''}`, taka(sale.vatAmount), { px: 18 });
  if (Number(sale.rounding)) pair('রাউন্ডিং', taka(sale.rounding), { px: 16 });
  pair('সর্বমোট', taka(sale.net), { px: 26, bold: true });
  rule();
  sale.payments.forEach((p) => {
    pair(p.methodBn || p.method, taka(p.tendered || p.amount), { px: 18 });
    if (p.reference) line('  Ref: ' + p.reference, { px: 15 });
    if (Number(p.change)) pair('ফেরত', taka(p.change), { px: 18 });
  });
  if (Number(sale.due) > 0) pair('বাকি', taka(sale.due), { px: 20, bold: true });
  rule();
  line(header.footer || 'বিফওয়ালায় আসার জন্য ধন্যবাদ', { px: 18, align: 'center' });
  y += Math.round(10 * s);

  // Trim to content height, rounded up to a multiple of 8 for the printer.
  const h = Math.ceil(y / 8) * 8;
  const out = document.createElement('canvas');
  out.width = width;
  out.height = h;
  out.getContext('2d').drawImage(canvas, 0, 0);
  return out;
}

/** Kitchen ticket: big item names and quantities, no prices. */
export async function renderKot(kot, { width = 384 } = {}) {
  await ensureFonts();
  const s = width / 384, pad = Math.round(4 * s);
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = 2000;
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, width, canvas.height); g.fillStyle = '#000';
  let y = 0;
  const font = (px, bold) => { g.font = `${bold ? 700 : 400} ${Math.round(px * s)}px ${FONT}`; };
  const text = (t, px, bold, align = 'left') => { font(px, bold); y += Math.round(px * s); g.textAlign = align;
    g.fillText(t, align === 'center' ? width / 2 : align === 'right' ? width - pad : pad, y); y += Math.round(6 * s); };
  const rule = () => { y += 4 * s; g.fillRect(pad, y, width - 2 * pad, Math.max(1, 2 * s)); y += 8 * s; };
  text(kot.cancel ? 'KOT – বাতিল' : 'KOT', 30, true, 'center');
  text(`KOT ${kot.kotNo}  ·  বিল ${kot.billLabel}`, 20, true, 'center');
  text(`${kot.orderTypeBn}${kot.tableNo ? '  ·  টেবিল ' + kot.tableNo : ''}`, 20, false, 'center');
  text(dhakaTimeText(kot.createdAt), 16, false, 'center');
  rule();
  kot.items.forEach((it) => {
    font(24, true); y += Math.round(24 * s); g.textAlign = 'left';
    g.fillText(`${it.qty} ×  ${it.name}`, pad, y); y += Math.round(6 * s);
    if (it.note) text('   ➜ ' + it.note, 18, false);
  });
  if (kot.note) { rule(); text('নোট: ' + kot.note, 18, false); }
  y += 16 * s;
  const h = Math.ceil(y / 8) * 8;
  const out = document.createElement('canvas');
  out.width = width; out.height = h;
  out.getContext('2d').drawImage(canvas, 0, 0);
  return out;
}
