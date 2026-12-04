// Child process: image on stdin -> 320x320 transparent PNG on stdout, then exit.
// Runs apart from the bot so the model's RAM (~0.7 GB) is returned to the OS after every image.
// usage: node worker.js <modelPath> <outline 0|1>
// exit codes: 0 ok, 1 other error, 2 no subject found, 3 not a readable image
const ort = require('onnxruntime-node');
const { createCanvas, loadImage } = require('@napi-rs/canvas');

const SIZE = 1024; // IS-Net input is fixed at 1024x1024
const OUT = 320; // sticker size
const OUTLINE = 6;

const [modelPath, outlineArg] = process.argv.slice(2);

function readStdin() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    process.stdin.on('data', (c) => chunks.push(c));
    process.stdin.on('end', () => resolve(Buffer.concat(chunks)));
    process.stdin.on('error', reject);
  });
}

function fail(code, message) {
  process.stderr.write(message);
  process.exit(code);
}

async function main() {
  let img;
  try {
    img = await loadImage(await readStdin());
  } catch (e) {
    return fail(3, e.message);
  }
  // Cap the working size: a small PNG can decode to e.g. 14000x14000 (measured 3.4 GB peak);
  // the output is only 320 px, so 2048 loses nothing visible
  const MAX_SIDE = 2048;
  if (Math.max(img.width, img.height) > MAX_SIDE) {
    const k = MAX_SIDE / Math.max(img.width, img.height);
    const small = createCanvas(Math.round(img.width * k), Math.round(img.height * k));
    small.getContext('2d').drawImage(img, 0, 0, small.width, small.height);
    img = small;
  }
  const W = img.width;
  const H = img.height;

  // Input tensor: CHW float32, scaled by the brightest channel value, mean 0.5, std 1
  const rc = createCanvas(SIZE, SIZE);
  const rctx = rc.getContext('2d');
  rctx.drawImage(img, 0, 0, SIZE, SIZE);
  const px = rctx.getImageData(0, 0, SIZE, SIZE).data;
  let max = 1;
  for (let i = 0; i < px.length; i += 4) max = Math.max(max, px[i], px[i + 1], px[i + 2]);
  const plane = SIZE * SIZE;
  const input = new Float32Array(3 * plane);
  for (let p = 0; p < plane; p++) {
    for (let ch = 0; ch < 3; ch++) input[ch * plane + p] = px[p * 4 + ch] / max - 0.5;
  }

  // Memory arena off: saved ~35% peak RSS in the spike
  const session = await ort.InferenceSession.create(modelPath, {
    graphOptimizationLevel: 'all',
    enableCpuMemArena: false,
    enableMemPattern: false,
  });
  const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, SIZE, SIZE]) });
  const pred = out[session.outputNames[0]].data;
  let lo = Infinity;
  let hi = -Infinity;
  for (let p = 0; p < plane; p++) {
    lo = Math.min(lo, pred[p]);
    hi = Math.max(hi, pred[p]);
  }

  // Mask: min-max normalised, then hardened so "probably subject" becomes opaque
  const mc = createCanvas(SIZE, SIZE);
  const mctx = mc.getContext('2d');
  const md = mctx.createImageData(SIZE, SIZE);
  const range = hi - lo || 1;
  for (let p = 0; p < plane; p++) {
    const v = Math.min(1, Math.max(0, ((pred[p] - lo) / range - 0.1) / 0.3));
    md.data[p * 4 + 3] = Math.round(v * 255);
  }
  mctx.putImageData(md, 0, 0);

  const cut = createCanvas(W, H);
  const cctx = cut.getContext('2d');
  cctx.drawImage(img, 0, 0);
  cctx.globalCompositeOperation = 'destination-in';
  cctx.drawImage(mc, 0, 0, W, H);

  // Bounding box of the subject
  const d = cctx.getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (d[(y * W + x) * 4 + 3] > 20) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  // Measured: blank/solid images peak at hi < 0.05, real subjects at ~1.0
  if (x1 < 0 || hi < 0.5) return fail(2, 'no subject');
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;

  const outline = outlineArg === '1';
  const box = outline ? OUT - 2 * OUTLINE - 2 : OUT;
  const scale = box / Math.max(bw, bh);
  const dw = bw * scale;
  const dh = bh * scale;
  const dx = (OUT - dw) / 2;
  const dy = (OUT - dh) / 2;

  const res = createCanvas(OUT, OUT);
  const ctx = res.getContext('2d');
  if (outline) {
    // White silhouette stamped around a 6 px circle under the subject
    const sil = createCanvas(OUT, OUT);
    const sctx = sil.getContext('2d');
    sctx.drawImage(cut, x0, y0, bw, bh, dx, dy, dw, dh);
    sctx.globalCompositeOperation = 'source-in';
    sctx.fillStyle = '#fff';
    sctx.fillRect(0, 0, OUT, OUT);
    for (let i = 0; i < 32; i++) {
      const t = (i / 32) * 2 * Math.PI;
      ctx.drawImage(sil, Math.cos(t) * OUTLINE, Math.sin(t) * OUTLINE);
    }
  }
  ctx.drawImage(cut, x0, y0, bw, bh, dx, dy, dw, dh);
  process.stdout.write(await res.encode('png'));
}

main().catch((e) => fail(1, e.stack || String(e)));
