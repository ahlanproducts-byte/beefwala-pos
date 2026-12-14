// Bill numbers come from blocks reserved on the server for this device, branch and business date.
// Taking a number is local, so billing never waits for the network and never makes a duplicate.
import * as db from './db.js';
import { call } from './api.js';

const KEEP_AT_LEAST = 40;

export async function remaining(date) {
  const blocks = await db.all('blocks', 'businessDate', date);
  return blocks.reduce((n, b) => n + Math.max(0, b.end - b.next + 1), 0);
}

/** While online, keep at least 40 numbers ready for today (and tomorrow after 10 pm). */
export async function ensureBlocks(date, tomorrow) {
  for (const d of [date, tomorrow].filter(Boolean)) {
    let left = await remaining(d);
    let guard = 0;
    while (left < KEEP_AT_LEAST && guard++ < 3) {
      const blk = await call('reserveBlock', { businessDate: d }, { auth: 'device' });
      await db.put('blocks', { blockId: blk.blockId, businessDate: blk.businessDate, start: blk.start, end: blk.end, next: blk.start });
      left = await remaining(d);
    }
  }
}

export async function takeNext(date) {
  const run = () => db.atomic(['blocks'], async ({ blocks }, req) => {
    const list = (await req(blocks.index('businessDate').getAll(date))).filter((b) => b.next <= b.end).sort((a, b) => a.start - b.start);
    if (!list.length) throw Object.assign(new Error('NO_BILL_NUMBERS'), { code: 'NO_BILL_NUMBERS' });
    const blk = list[0];
    const no = blk.next;
    blk.next += 1;
    await req(blocks.put(blk));
    return no;
  });
  return navigator.locks ? navigator.locks.request('bw-billno', run) : run();
}

/** Daily KOT counter per device: "<device no>-<sequence>". */
export async function nextKotNo(date, deviceNo) {
  const key = 'kot:' + date;
  const run = async () => { const n = ((await db.meta.get(key)) || 0) + 1; await db.meta.set(key, n); return `${deviceNo}-${String(n).padStart(3, '0')}`; };
  return navigator.locks ? navigator.locks.request('bw-kot', run) : run();
}
