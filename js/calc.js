// Bill arithmetic. Must stay identical to calcSale_ in server/src/06_sales.gs (the server re-checks it).
export const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;

/**
 * @param cart  { items:[{qty, unitPrice, lineDiscount}], discountType:'PCT'|'AMT'|'', discountValue,
 *               deliveryCharge, vatEnabled, vatRate, vatMode:'EXCLUSIVE'|'INCLUSIVE' }
 * @returns totals plus per-line billDiscountShare, vatAmount and lineTotal (lines sum exactly to the bill)
 */
export function calcSale(cart) {
  let gross = 0, itemDiscount = 0;
  cart.items.forEach((it) => {
    gross += round2(Number(it.qty) * Number(it.unitPrice));
    itemDiscount += round2(it.lineDiscount || 0);
  });
  gross = round2(gross);
  itemDiscount = round2(itemDiscount);
  const sub = round2(gross - itemDiscount);
  let billDiscount = 0;
  if (cart.discountType === 'PCT') billDiscount = round2(sub * Number(cart.discountValue || 0) / 100);
  else if (cart.discountType === 'AMT') billDiscount = round2(Math.min(Number(cart.discountValue || 0), sub));
  const after = round2(sub - billDiscount);
  const rate = cart.vatEnabled ? Number(cart.vatRate || 0) : 0;
  const delivery = round2(cart.deliveryCharge || 0);
  let vat, total;
  if (rate > 0 && cart.vatMode === 'INCLUSIVE') { vat = round2(after - after / (1 + rate / 100)); total = after + delivery; }
  else { vat = round2(after * rate / 100); total = after + vat + delivery; }
  total = round2(total);
  const net = Math.round(total);

  // Spread the bill discount and VAT over lines by value, so product reports add up.
  const lines = cart.items.map((it) => ({ base: round2(Number(it.qty) * Number(it.unitPrice) - Number(it.lineDiscount || 0)) }));
  let shareLeft = billDiscount, vatLeft = vat;
  lines.forEach((l, i) => {
    const last = i === lines.length - 1;
    l.billDiscountShare = last ? round2(shareLeft) : (sub ? round2(billDiscount * l.base / sub) : 0);
    shareLeft = round2(shareLeft - l.billDiscountShare);
    const lineAfter = round2(l.base - l.billDiscountShare);
    l.vatAmount = last ? round2(vatLeft) : (after ? round2(vat * lineAfter / after) : 0);
    vatLeft = round2(vatLeft - l.vatAmount);
    l.lineTotal = round2(lineAfter + (cart.vatMode === 'INCLUSIVE' ? 0 : l.vatAmount));
  });
  return { gross, itemDiscount, billDiscount, vatAmount: vat, rounding: round2(net - total), net, delivery, lines,
           discountTotal: round2(itemDiscount + billDiscount) };
}
