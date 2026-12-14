// Printer connections. Which one a device uses is chosen in Settings and stored per device.
//   browser-58 / browser-80 : system print dialog, receipt picture sized to the roll
//   browser-a4              : system print dialog, A4 bill (HP Laser 1008w)
//   serial                  : Chrome on Windows -> Bluetooth "COM port" of the Rongta (Web Serial)
//   ble                     : Chrome on Android/Windows -> printer that supports Bluetooth Low Energy
//   rawbt                   : Android -> the free RawBT app sends the bytes to the paired printer
import { renderReceipt, renderKot } from './receipt.js';
import { canvasToEscPos } from './escpos.js';
import { meta } from '../db.js';
import { taka, timeText as dhakaTimeText } from '../util.js';

export const MODES = [
  { id: 'none', label: 'প্রিন্ট করবে না' },
  { id: 'browser-58', label: 'ব্রাউজার প্রিন্ট – ৫৮ মিমি রোল' },
  { id: 'browser-80', label: 'ব্রাউজার প্রিন্ট – ৮০ মিমি রোল' },
  { id: 'browser-a4', label: 'ব্রাউজার প্রিন্ট – A4 (HP Laser)' },
  { id: 'serial', label: 'ব্লুটুথ COM পোর্ট – Windows (Rongta)' },
  { id: 'ble', label: 'ব্লুটুথ BLE – সরাসরি' },
  { id: 'rawbt', label: 'RawBT অ্যাপ – Android (Rongta)' },
];

export async function getSettings() {
  const s = (await meta.get('printer')) || {};
  return { mode: s.mode || 'browser-58', kotMode: s.kotMode || 'none', copies: s.copies || 1, header: s.header || {},
           widthMm: s.widthMm || '', leftMm: s.leftMm || '' };
}
export const saveSettings = (s) => meta.set('printer', s);

const widthFor = (mode) => (mode === 'browser-80' ? 576 : 384);
export const KOT_MODES = [{ id: 'none', label: 'KOT প্রিন্ট হবে না' }, { id: 'same', label: 'রিসিট প্রিন্টারেই' }].concat(
  [{ id: 'browser-58', label: 'ব্রাউজার প্রিন্ট – ৫৮ মিমি' }, { id: 'browser-80', label: 'ব্রাউজার প্রিন্ট – ৮০ মিমি' },
   { id: 'serial', label: 'ব্লুটুথ COM পোর্ট' }, { id: 'ble', label: 'ব্লুটুথ BLE' }, { id: 'rawbt', label: 'RawBT অ্যাপ' }]);

export async function printSale(sale, { reprint = false, header = {} } = {}) {
  const st = await getSettings();
  const h = { ...header, ...Object.fromEntries(Object.entries(st.header || {}).filter(([, v]) => v)) };
  if (st.mode === 'none') return;
  if (st.mode === 'browser-a4') return printA4(sale, { header: h }, reprint);
  const canvas = await renderReceipt(sale, { width: widthFor(st.mode), reprint, header: h });
  return sendCanvas(canvas, st.mode);
}

export async function printKot(kot) {
  const st = await getSettings();
  if (st.kotMode === 'none') return;
  const mode = st.kotMode === 'same' ? st.mode : st.kotMode;
  if (mode === 'none' || mode === 'browser-a4') return;
  const canvas = await renderKot(kot, { width: widthFor(mode) });
  return sendCanvas(canvas, mode);
}

async function sendCanvas(canvas, mode) {
  if (mode === 'browser-58' || mode === 'browser-80') return printImage(canvas, mode === 'browser-80' ? 80 : 58);
  const bytes = canvasToEscPos(canvas);
  if (mode === 'serial') return sendSerial(bytes);
  if (mode === 'ble') return sendBle(bytes);
  if (mode === 'rawbt') return sendRawBt(bytes);
  throw new Error('Unknown printer mode ' + mode);
}

// ---------- system print dialog ----------
function printHtml(html) {
  // window.print() blocks until the dialog closes (or returns at once with --kiosk-printing),
  // so the next print (e.g. the KOT) starts only after this one has been handed to the printer.
  return new Promise((resolve) => {
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.append(f);
    f.srcdoc = html;
    f.onload = () => {
      const w = f.contentWindow;
      const go = () => { w.focus(); w.print(); setTimeout(() => f.remove(), 30000); resolve(); };
      const img = w.document.querySelector('img');
      if (img && !img.complete) img.onload = go; else go();
    };
  });
}

async function printImage(canvas, mm) {
  // Printable width differs by printer driver (an 80 mm roll prints about 64–72 mm), so the
  // receipt width and left gap can be tuned per device in the Device screen.
  const st = await getSettings();
  const width = Number(st.widthMm) || (mm === 80 ? 64 : 46);
  const left = Number(st.leftMm) || 0;
  const src = canvas.toDataURL('image/png');
  return printHtml(`<!doctype html><html><head><style>
    @page { margin: 0; }
    html, body { margin: 0; padding: 0; }
    img { width: ${width}mm; display: block; margin: 0 0 0 ${left}mm; image-rendering: pixelated; }
  </style></head><body><img src="${src}"></body></html>`);
}

function printA4(sale, st, reprint) {
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fontUrl = new URL('../../fonts/', import.meta.url).href;
  const rows = sale.items.map((it, i) => `<tr><td>${i + 1}</td><td>${esc(it.name)}</td><td class="r">${it.qty}</td>
    <td class="r">${taka(it.unitPrice)}</td><td class="r">${taka(it.lineTotal)}</td></tr>`).join('');
  const pays = sale.payments.map((p) => `<tr><td>${esc(p.methodBn || p.method)}</td><td class="r">${taka(p.amount)}</td></tr>`).join('');
  return printHtml(`<!doctype html><html><head><meta charset="utf-8"><style>
    @font-face { font-family: NSB; src: url(${fontUrl}noto-sans-bengali-bengali-400-normal.woff2); unicode-range: U+0980-09FF, U+200C-200D; }
    @font-face { font-family: NSB; src: url(${fontUrl}noto-sans-bengali-latin-400-normal.woff2); unicode-range: U+0000-00FF; }
    @font-face { font-family: NSB; font-weight: 700; src: url(${fontUrl}noto-sans-bengali-bengali-700-normal.woff2); unicode-range: U+0980-09FF; }
    @font-face { font-family: NSB; font-weight: 700; src: url(${fontUrl}noto-sans-bengali-latin-700-normal.woff2); unicode-range: U+0000-00FF; }
    @page { size: A4; margin: 15mm; }
    body { font-family: NSB, sans-serif; font-size: 11pt; color: #000; }
    h1 { margin: 0; font-size: 20pt; } .muted { color: #444; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; }
    th, td { border-bottom: 1px solid #999; padding: 6px 4px; text-align: left; } .r { text-align: right; }
    .tot td { border: 0; padding: 3px 4px; } .big { font-size: 14pt; font-weight: 700; }
  </style></head><body>
    <h1>${esc(sale.branchName)}</h1>
    <div class="muted">${esc((st.header && st.header.address) || '')} ${esc((st.header && st.header.phone) || '')}</div>
    ${reprint ? '<p><b>REPRINT</b></p>' : ''}
    ${sale.customer && (sale.customer.name || sale.customer.phone) ? `<p>কাস্টমার: ${esc([sale.customer.name, sale.customer.phone, sale.customer.address].filter(Boolean).join(', '))}</p>` : ''}
    <p><b>বিল নং: ${esc(sale.billLabel)}</b> &nbsp; ${esc(dhakaTimeText(sale.createdAt))} &nbsp; ${esc(sale.orderTypeBn)} &nbsp; ক্যাশিয়ার: ${esc(sale.cashierName)}</p>
    <table><thead><tr><th>#</th><th>আইটেম</th><th class="r">পরিমাণ</th><th class="r">দাম</th><th class="r">মোট</th></tr></thead><tbody>${rows}</tbody></table>
    <table class="tot" style="width:45%;margin-left:55%">
      <tr><td>মোট</td><td class="r">${taka(sale.gross)}</td></tr>
      ${(Number(sale.itemDiscount || 0) + Number(sale.billDiscount || 0)) ? `<tr><td>ডিসকাউন্ট</td><td class="r">-${taka(Number(sale.itemDiscount || 0) + Number(sale.billDiscount || 0))}</td></tr>` : ''}
      ${Number(sale.deliveryCharge) ? `<tr><td>ডেলিভারি চার্জ</td><td class="r">${taka(sale.deliveryCharge)}</td></tr>` : ''}
      ${Number(sale.vatAmount) ? `<tr><td>VAT ${sale.vatRate}%</td><td class="r">${taka(sale.vatAmount)}</td></tr>` : ''}
      <tr class="big"><td>সর্বমোট</td><td class="r">${taka(sale.net)}</td></tr>${pays}
    </table>
    <p class="muted" style="margin-top:30px">${esc((st.header && st.header.footer) || 'বিফওয়ালায় আসার জন্য ধন্যবাদ')}</p>
  </body></html>`);
}

// ---------- Web Serial (Windows: paired Bluetooth printer appears as a COM port) ----------
let serialPort;
export async function connectSerial() {
  if (!('serial' in navigator)) throw new Error('এই ব্রাউজারে Web Serial নেই (Chrome/Edge লাগবে)');
  serialPort = await navigator.serial.requestPort();
  return serialPort;
}
async function sendSerial(bytes) {
  if (!serialPort) {
    const ports = 'serial' in navigator ? await navigator.serial.getPorts() : [];
    serialPort = ports[0];
  }
  if (!serialPort) throw new Error('প্রিন্টার সংযুক্ত নেই। সেটিংস থেকে "প্রিন্টার যুক্ত করুন" চাপুন।');
  if (!serialPort.writable) await serialPort.open({ baudRate: 9600 });
  const writer = serialPort.writable.getWriter();
  try {
    for (let i = 0; i < bytes.length; i += 1024) {
      await writer.write(bytes.slice(i, i + 1024));
      await new Promise((r) => setTimeout(r, 20));
    }
  } finally {
    writer.releaseLock();
  }
}

// ---------- Web Bluetooth (only printers that support Bluetooth Low Energy) ----------
const BLE_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
];
let bleChar;
export async function connectBle() {
  if (!navigator.bluetooth) throw new Error('এই ব্রাউজারে Web Bluetooth নেই');
  const dev = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BLE_SERVICES });
  const server = await dev.gatt.connect();
  for (const uuid of BLE_SERVICES) {
    try {
      const svc = await server.getPrimaryService(uuid);
      for (const ch of await svc.getCharacteristics()) {
        if (ch.properties.write || ch.properties.writeWithoutResponse) { bleChar = ch; return dev.name; }
      }
    } catch (e) { /* service not on this printer */ }
  }
  throw new Error('এই প্রিন্টার BLE দিয়ে লেখা যায় না। Android-এ RawBT, Windows-এ COM পোর্ট ব্যবহার করুন।');
}
async function sendBle(bytes) {
  if (!bleChar) throw new Error('BLE প্রিন্টার সংযুক্ত নেই। সেটিংস থেকে যুক্ত করুন।');
  for (let i = 0; i < bytes.length; i += 180) {
    const part = bytes.slice(i, i + 180);
    if (bleChar.properties.writeWithoutResponse) await bleChar.writeValueWithoutResponse(part);
    else await bleChar.writeValue(part);
  }
}

// ---------- RawBT (Android app that prints to a paired Bluetooth printer) ----------
function sendRawBt(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const b64 = btoa(bin);
  window.location.href = `intent:base64,${b64}#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;`;
}
