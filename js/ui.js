// Reusable screen pieces: toast, modal dialogs, manager-PIN approval, tables, tabs, CSV and print.
import { el, taka, qtyText, esc } from './util.js';
import { approvers, checkPin, state } from './state.js';

export function toast(msg, bad = false, ms = 3500) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'toast' + (bad ? ' bad' : '');
  t.hidden = false;
  clearTimeout(t._h);
  t._h = setTimeout(() => { t.hidden = true; }, ms);
}

export function errText(e) { return (e && e.message) || String(e); }

/** Opens a dialog. build(close) returns the body; close(value) resolves the promise. */
export function modal(title, build, { wide = false } = {}) {
  return new Promise((resolve) => {
    const back = el('div', { class: 'modal-back' });
    const close = (v) => { back.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') close(null); };
    document.addEventListener('keydown', onKey);
    const box = el('div', { class: 'modal' + (wide ? ' wide' : ''), role: 'dialog', 'aria-label': title },
      el('div', { class: 'modal-head' }, el('h3', {}, title), el('button', { class: 'x', 'aria-label': 'বন্ধ', onclick: () => close(null) }, '✕')),
      el('div', { class: 'modal-body' }, build(close)));
    back.append(box);
    back.addEventListener('pointerdown', (e) => { if (e.target === back) close(null); });
    document.body.append(back);
    const first = box.querySelector('input,select,textarea');
    if (first) setTimeout(() => { if (!box.contains(document.activeElement)) first.focus(); }, 30);
  });
}

export function confirmBox(text, yes = 'হ্যাঁ') {
  return modal('নিশ্চিত করুন', (close) => [el('p', {}, text),
    el('div', { class: 'row-btns' }, el('button', { class: 'btn secondary', onclick: () => close(false) }, 'না'),
      el('button', { class: 'btn', onclick: () => close(true) }, yes))]);
}

export function prompt(title, { label = '', type = 'text', value = '', required = true } = {}) {
  return modal(title, (close) => {
    const inp = el('input', { type, value, inputmode: type === 'number' ? 'decimal' : null });
    const go = (e) => { e.preventDefault(); if (required && !inp.value.trim()) return; close(inp.value.trim()); };
    return el('form', { onsubmit: go }, label ? el('label', {}, label) : null, inp, el('button', { class: 'btn wide', type: 'submit' }, 'ঠিক আছে'));
  });
}

/**
 * Asks a person who is allowed (manager etc.) to approve on this device with their PIN.
 * Works offline. Returns their userId, or null if cancelled.
 */
export function approval(title, code, pct, amount) {
  const list = approvers(code, pct, amount);
  if (!list.length) { toast('এই ডিভাইসে অনুমোদন দেওয়ার মতো কেউ নেই', true, 5000); return Promise.resolve(null); }
  return modal(title, (close) => {
    const who = el('select', {}, list.map((u) => el('option', { value: u.userId }, `${u.fullName} (${u.roleName})`)));
    const pin = el('input', { type: 'password', inputmode: 'numeric', class: 'pin', maxlength: 6, autocomplete: 'off' });
    const err = el('div', { class: 'err' });
    const go = async (e) => {
      e.preventDefault();
      const u = list.find((x) => x.userId === who.value);
      if (await checkPin(u, pin.value)) close(u.userId);
      else { err.textContent = 'ভুল পিন'; pin.value = ''; }
    };
    return el('form', { onsubmit: go }, el('p', { class: 'hint' }, 'অনুমোদনকারী নিজের পিন দেবেন'),
      el('label', {}, 'অনুমোদনকারী'), who, el('label', {}, 'পিন'), pin, el('button', { class: 'btn wide', type: 'submit' }, 'অনুমোদন'), err);
  });
}

export function field(label, input, hint) {
  return el('div', { class: 'field' }, el('label', {}, label), input, hint ? el('div', { class: 'hint' }, hint) : null);
}

export const input = (attrs = {}) => el('input', attrs);
export const select = (options, value, attrs = {}) => el('select', attrs,
  options.map((o) => (Array.isArray(o) ? el('option', { value: o[0], selected: String(o[0]) === String(value) }, o[1]) : el('option', { value: o, selected: o === value }, o))));

export function cellText(col, v) {
  if (v === null || v === undefined || v === '') return '';
  if (col.money) return taka(v);
  if (typeof v === 'number') return qtyText(v);
  if (typeof v === 'boolean') return v ? 'হ্যাঁ' : 'না';
  return String(v);
}

/** columns: [{key,label,money,sum,render}] ; actions: (row) => [buttons] */
export function table(columns, rows, { actions, totals, empty = 'কিছু নেই', onRow } = {}) {
  const head = el('tr', {}, columns.map((c) => el('th', { class: c.money || c.num ? 'r' : '' }, c.label)), actions ? el('th', {}) : null);
  const body = rows.length ? rows.map((r) => el('tr', { class: onRow ? 'click' : '', onclick: onRow ? () => onRow(r) : null },
    columns.map((c) => el('td', { class: c.money || c.num || typeof r[c.key] === 'number' ? 'r' : '' }, c.render ? c.render(r) : cellText(c, r[c.key]))),
    actions ? el('td', { class: 'acts' }, actions(r)) : null))
    : [el('tr', {}, el('td', { colspan: columns.length + (actions ? 1 : 0), class: 'empty' }, empty))];
  const foot = totals && Object.keys(totals).length ? el('tfoot', {}, el('tr', {}, columns.map((c, i) =>
    el('td', { class: 'r' }, i === 0 ? 'মোট' : (c.key in totals ? cellText(c, totals[c.key]) : ''))), actions ? el('td', {}) : null)) : null;
  return el('div', { class: 'table-wrap' }, el('table', { class: 'list' }, el('thead', {}, head), el('tbody', {}, body), foot));
}

export function tabs(defs, onPick, current) {
  const bar = el('div', { class: 'tabs' });
  defs.forEach((d) => bar.append(el('button', { class: d.id === current ? 'on' : '', onclick: () => onPick(d.id) }, d.label)));
  return bar;
}

/** CSV with a BOM so Excel opens Bangla correctly. */
export function downloadCsv(filename, columns, rows) {
  const q = (v) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const lines = [columns.map((c) => q(c.label)).join(',')].concat(rows.map((r) => columns.map((c) => q(r[c.key])).join(',')));
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = el('a', { href: URL.createObjectURL(blob), download: filename });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/** Prints a report on A4 (or "Save as PDF" in the print dialog). */
export function printReport(title, subtitle, columns, rows, totals) {
  const fontUrl = new URL('../fonts/', import.meta.url).href;
  const th = columns.map((c) => `<th${c.money ? ' class="r"' : ''}>${esc(c.label)}</th>`).join('');
  const tr = rows.map((r) => '<tr>' + columns.map((c) => `<td${c.money || typeof r[c.key] === 'number' ? ' class="r"' : ''}>${esc(cellText(c, r[c.key]))}</td>`).join('') + '</tr>').join('');
  const tf = totals && Object.keys(totals).length ? '<tfoot><tr>' + columns.map((c, i) => `<td class="r">${i === 0 ? 'মোট' : esc(c.key in totals ? cellText(c, totals[c.key]) : '')}</td>`).join('') + '</tr></tfoot>' : '';
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    @font-face{font-family:NSB;src:url(${fontUrl}noto-sans-bengali-bengali-400-normal.woff2);unicode-range:U+0980-09FF,U+200C-200D}
    @font-face{font-family:NSB;src:url(${fontUrl}noto-sans-bengali-latin-400-normal.woff2);unicode-range:U+0000-00FF,U+2000-206F}
    @font-face{font-family:NSB;font-weight:700;src:url(${fontUrl}noto-sans-bengali-bengali-700-normal.woff2);unicode-range:U+0980-09FF}
    @font-face{font-family:NSB;font-weight:700;src:url(${fontUrl}noto-sans-bengali-latin-700-normal.woff2);unicode-range:U+0000-00FF}
    @page{size:A4 ${columns.length > 8 ? 'landscape' : 'portrait'};margin:12mm} body{font-family:NSB,sans-serif;font-size:9.5pt}
    h1{font-size:15pt;margin:0} .sub{color:#555;margin:2px 0 10px} table{width:100%;border-collapse:collapse}
    th,td{border-bottom:1px solid #bbb;padding:4px 5px;text-align:left} th{background:#f3f3f3} .r{text-align:right} tfoot td{font-weight:700;border-top:2px solid #333}
  </style></head><body><h1>${esc(title)}</h1><div class="sub">${esc(subtitle)}</div><table><thead><tr>${th}</tr></thead><tbody>${tr}</tbody>${tf}</table></body></html>`;
  const f = el('iframe', { style: 'position:fixed;right:0;bottom:0;width:0;height:0;border:0' });
  document.body.append(f);
  f.srcdoc = html;
  f.onload = () => { setTimeout(() => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 60000); }, 300); };
}

export function onlineOnly(container) {
  if (navigator.onLine) return false;
  container.replaceChildren(el('div', { class: 'card notice' }, el('h3', {}, 'ইন্টারনেট লাগবে'),
    el('p', {}, 'এই অংশটা সার্ভার থেকে সরাসরি কাজ করে। ইন্টারনেট এলে আবার খুলুন। বিল, খরচ ও স্টক এন্ট্রি ইন্টারনেট ছাড়াও করা যায়।')));
  return true;
}

export function loading(container, text = 'লোড হচ্ছে…') { container.replaceChildren(el('div', { class: 'empty' }, text)); }

export const who = () => state.user;
