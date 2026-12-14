// Turns a canvas into ESC/POS raster commands (GS v 0), understood by Rongta and most
// other thermal printers. The picture is sent in bands so small printers do not overflow.

const BAND = 96; // rows per raster command

export function canvasToEscPos(canvas, { feedLines = 4, cut = false } = {}) {
  const w = canvas.width, h = canvas.height;
  const bytesPerRow = Math.ceil(w / 8);
  const px = canvas.getContext('2d').getImageData(0, 0, w, h).data;
  const chunks = [Uint8Array.from([0x1b, 0x40])]; // ESC @ : initialise

  for (let y0 = 0; y0 < h; y0 += BAND) {
    const rows = Math.min(BAND, h - y0);
    const band = new Uint8Array(8 + bytesPerRow * rows);
    band.set([0x1d, 0x76, 0x30, 0x00, bytesPerRow & 0xff, bytesPerRow >> 8, rows & 0xff, rows >> 8]);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < w; x++) {
        const i = ((y0 + y) * w + x) * 4;
        const lum = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
        const dark = px[i + 3] > 127 && lum < 160;
        if (dark) band[8 + y * bytesPerRow + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
    chunks.push(band);
  }
  chunks.push(Uint8Array.from([0x1b, 0x64, feedLines])); // ESC d n : feed
  if (cut) chunks.push(Uint8Array.from([0x1d, 0x56, 0x42, 0x00])); // GS V : cut (ignored by mobile printers)

  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  chunks.forEach((c) => { out.set(c, o); o += c.length; });
  return out;
}
