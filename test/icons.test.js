import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';

// Minimal decoder for 8-bit RGBA PNGs: returns the unfiltered pixel bytes.
function rgba(png) {
  assert.deepEqual([png[24], png[25]], [8, 6], 'expected 8-bit RGBA');
  const chunks = [];
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) {
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT') {
      chunks.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
    }
  }
  const raw = inflateSync(Buffer.concat(chunks));
  const stride = png.readUInt32BE(16) * 4;
  const out = Buffer.alloc(stride * png.readUInt32BE(20));
  for (let i = 0; i < out.length; i++) {
    const x = i % stride;
    const y = (i - x) / stride;
    const a = x >= 4 ? out[i - 4] : 0;
    const b = y ? out[i - stride] : 0;
    const c = x >= 4 && y ? out[i - stride - 4] : 0;
    const p = a + b - c;
    const [pa, pb, pc] = [a, b, c].map((v) => Math.abs(p - v));
    const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
    const add = [0, a, b, (a + b) >> 1, paeth][raw[y * (stride + 1)]];
    out[i] = (raw[y * (stride + 1) + 1 + x] + add) & 255;
  }
  return out;
}

// Once shipped as blank green squares: the converter dropped the "$" strokes.
test('every icon has the white glyph, not just the background', async () => {
  for (const size of [16, 32, 48, 128]) {
    const px = rgba(await readFile(new URL(`../static/icons/icon-${size}.png`, import.meta.url)));
    let light = 0;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i] > 180 && px[i + 1] > 180 && px[i + 2] > 180 && px[i + 3] > 180) light++;
    }
    assert.ok(light > (size * size) / 20, `icon-${size}: only ${light} light pixels`);
  }
});
