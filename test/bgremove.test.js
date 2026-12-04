const test = require('node:test');
const assert = require('node:assert');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const { removeBackground, toEmoji, toSticker } = require('../src/bgremove');

// Red circle (r=120) on a white 600x400 background
function circlePng() {
  const c = createCanvas(600, 400);
  const x = c.getContext('2d');
  x.fillStyle = '#fff';
  x.fillRect(0, 0, 600, 400);
  x.fillStyle = '#e00000';
  x.beginPath();
  x.arc(300, 200, 120, 0, Math.PI * 2);
  x.fill();
  return c.encode('png');
}

async function pixels(png) {
  const img = await loadImage(png);
  const c = createCanvas(img.width, img.height);
  const x = c.getContext('2d');
  x.drawImage(img, 0, 0);
  return { w: img.width, h: img.height, d: x.getImageData(0, 0, img.width, img.height).data };
}

// True if some opaque, near-white pixel exists (only the outline can produce one)
function hasWhiteRing({ d }) {
  for (let i = 0; i < d.length; i += 4) {
    if (d[i] >= 240 && d[i + 1] >= 240 && d[i + 2] >= 240 && d[i + 3] >= 200) return true;
  }
  return false;
}

test('cuts out a subject into a 320x320 transparent PNG', { timeout: 600_000 }, async () => {
  const p = await pixels(await removeBackground(await circlePng(), { outline: false }));
  assert.strictEqual(p.w, 320);
  assert.strictEqual(p.h, 320);
  assert.strictEqual(p.d[(2 * 320 + 2) * 4 + 3], 0, 'corner is transparent');
  assert.strictEqual(p.d[(160 * 320 + 160) * 4 + 3], 255, 'centre is opaque');
});

test('adds a white outline only when asked', { timeout: 120_000 }, async () => {
  const png = await circlePng();
  assert.ok(hasWhiteRing(await pixels(await removeBackground(png, { outline: true }))));
  assert.ok(!hasWhiteRing(await pixels(await removeBackground(png, { outline: false }))));
});

test('rejects a blank image with NO_SUBJECT', { timeout: 120_000 }, async () => {
  const c = createCanvas(400, 400);
  const x = c.getContext('2d');
  x.fillStyle = '#fff';
  x.fillRect(0, 0, 400, 400);
  await assert.rejects(removeBackground(await c.encode('png')), { code: 'NO_SUBJECT' });
});

test('rejects non-images with BAD_IMAGE', { timeout: 120_000 }, async () => {
  await assert.rejects(removeBackground(Buffer.from('not an image')), { code: 'BAD_IMAGE' });
});

test('queues concurrent calls', { timeout: 120_000 }, async () => {
  const png = await circlePng();
  const [a, b] = await Promise.all([removeBackground(png), removeBackground(png)]);
  assert.strictEqual((await pixels(a)).w, 320);
  assert.strictEqual((await pixels(b)).w, 320);
});

test('emoji is 128x128 <= 256 KB and sticker <= 512 KB', { timeout: 120_000 }, async () => {
  const png = await removeBackground(await circlePng());
  const emoji = await toEmoji(png);
  const e = await pixels(emoji);
  assert.strictEqual(e.w, 128);
  assert.strictEqual(e.h, 128);
  assert.ok(emoji.length <= 256 * 1024);
  assert.ok((await toSticker(png)).length <= 512 * 1024);
});
