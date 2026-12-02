const { createCanvas } = require('@napi-rs/canvas');
const { GIFEncoder, quantize, applyPalette } = require('gifenc');

const SIZE = 300;
const R = SIZE / 2 - 8;
const FRAMES = 60;
const FRAME_MS = 50; // 60 x 50 ms = 3 s of spin
const COLORS = ['#e74c3c', '#f39c12', '#f1c40f', '#2ecc71', '#3498db', '#9b59b6', '#1abc9c', '#e84393'];
const FONT = '"Segoe UI", "Segoe UI Emoji", Arial, sans-serif';

/** Total play time of the GIF, so the caller can reveal the result after it stops. */
const SPIN_MS = FRAMES * FRAME_MS;

function drawWheel(names) {
  const c = createCanvas(SIZE, SIZE);
  const ctx = c.getContext('2d');
  const seg = (2 * Math.PI) / names.length;
  ctx.translate(SIZE / 2, SIZE / 2);
  const fontPx = Math.max(8, Math.min(16, Math.floor(260 / names.length)));
  names.forEach((name, i) => {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, R, i * seg, (i + 1) * seg);
    // Avoid two neighbours sharing a colour where the wheel wraps around.
    ctx.fillStyle = COLORS[(i === names.length - 1 && i % COLORS.length === 0 ? 1 : i) % COLORS.length];
    ctx.fill();
    ctx.save();
    ctx.rotate((i + 0.5) * seg);
    ctx.fillStyle = '#fff';
    ctx.font = `bold ${fontPx}px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(name.length > 14 ? `${name.slice(0, 13)}…` : name, R - 10, 0, R - 34); // maxWidth keeps text off the hub
    ctx.restore();
  });
  return c;
}

/**
 * Render a wheel-of-names GIF that spins, slows down and stops with `winnerIndex` under the pointer
 * (right side). Plays once. The winner is chosen by the caller; this is only the animation.
 */
async function renderWheel(names, winnerIndex) {
  const wheel = drawWheel(names);
  const seg = (2 * Math.PI) / names.length;
  // Land the winner's segment on angle 0 (the pointer), a little off-centre so it looks natural.
  const jitter = (Math.random() - 0.5) * seg * 0.6;
  const target = 5 * 2 * Math.PI + (2 * Math.PI - (winnerIndex + 0.5) * seg) + jitter;

  const frame = createCanvas(SIZE, SIZE);
  const ctx = frame.getContext('2d');
  const gif = GIFEncoder();
  let palette;
  for (let f = 0; f <= FRAMES; f++) {
    const t = f / FRAMES;
    const angle = target * (1 - (1 - t) ** 3); // ease-out cubic
    ctx.fillStyle = '#2b2d31'; // Discord dark background
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.save();
    ctx.translate(SIZE / 2, SIZE / 2);
    ctx.rotate(angle);
    ctx.drawImage(wheel, -SIZE / 2, -SIZE / 2);
    ctx.restore();
    // Hub and pointer.
    ctx.beginPath();
    ctx.arc(SIZE / 2, SIZE / 2, 18, 0, 2 * Math.PI);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(SIZE - 30, SIZE / 2);
    ctx.lineTo(SIZE - 2, SIZE / 2 - 12);
    ctx.lineTo(SIZE - 2, SIZE / 2 + 12);
    ctx.closePath();
    ctx.fillStyle = '#fff';
    ctx.fill();

    const { data } = ctx.getImageData(0, 0, SIZE, SIZE);
    palette ??= quantize(data, 128); // the colours never change, so one palette serves every frame
    const last = f === FRAMES;
    gif.writeFrame(applyPalette(data, palette), SIZE, SIZE, { palette: f === 0 ? palette : undefined, delay: last ? 5000 : FRAME_MS, repeat: -1 });
    await new Promise(setImmediate); // yield so music playback doesn't stutter while encoding
  }
  gif.finish();
  return Buffer.from(gif.bytes());
}

module.exports = { renderWheel, SPIN_MS };
