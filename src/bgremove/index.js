const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const logger = require('../logger');

const MODEL_URL = 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx';
const MODEL_PATH = path.join(__dirname, '..', '..', 'models', 'isnet-general-use.onnx');
const WORKER = path.join(__dirname, 'worker.js');
const EXIT_CODES = { 2: 'NO_SUBJECT', 3: 'BAD_IMAGE' };

let modelReady;
/** Download the model once (~176 MB) to models/, via a .part file so a broken download is never used. */
function ensureModel() {
  if (fs.existsSync(MODEL_PATH)) return Promise.resolve();
  modelReady ??= (async () => {
    logger.warn(null, 'bgremove', `Đang tải model tách nền lần đầu: ${MODEL_URL}`);
    // Timeout so a stalled download can't block the queue forever; streamed so 176 MB never sits in RAM
    const res = await fetch(MODEL_URL, { signal: AbortSignal.timeout(10 * 60_000) });
    if (!res.ok) throw new Error(`model download failed: ${res.status}`);
    fs.mkdirSync(path.dirname(MODEL_PATH), { recursive: true });
    const part = `${MODEL_PATH}.part`;
    try {
      await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(part));
    } catch (e) {
      fs.rmSync(part, { force: true });
      throw e;
    }
    fs.renameSync(part, MODEL_PATH);
  })().catch((e) => {
    modelReady = null; // let the next call retry
    throw e;
  });
  return modelReady;
}

// One worker at a time: each run peaks at ~0.7 GB RAM
let last = Promise.resolve();
function queued(fn) {
  const run = last.then(fn);
  last = run.catch(() => {});
  return run;
}

function runWorker(input, outline) {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, [WORKER, MODEL_PATH, outline ? '1' : '0'], { windowsHide: true, timeout: 60_000 });
    const chunks = [];
    let stderr = '';
    proc.stdout.on('data', (c) => chunks.push(c));
    proc.stderr.on('data', (c) => { stderr += c; });
    proc.stdin.on('error', () => {}); // worker may exit before reading everything (bad image)
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) return resolve(Buffer.concat(chunks));
      reject(Object.assign(new Error(stderr.trim() || `worker exited ${code}`), { code: EXIT_CODES[code] ?? 'FAILED' }));
    });
    proc.stdin.end(input);
  });
}

/**
 * Cut the subject out of an image: 320x320 transparent PNG, optional 6 px white outline.
 * Rejects with err.code 'NO_SUBJECT' | 'BAD_IMAGE' | 'FAILED'.
 */
function removeBackground(input, { outline = true } = {}) {
  return queued(async () => {
    try {
      await ensureModel();
    } catch (e) {
      throw Object.assign(e, { code: 'FAILED' });
    }
    return runWorker(input, outline);
  });
}

async function resize(png, size) {
  const c = createCanvas(size, size);
  c.getContext('2d').drawImage(await loadImage(png), 0, 0, size, size);
  return c.encode('png');
}

/** 128x128 emoji PNG (Discord limit 256 KB). */
function toEmoji(png) {
  return resize(png, 128);
}

/** Sticker PNG under Discord's 512 KB limit: scales down until it fits. */
async function toSticker(png) {
  let size = 320;
  let out = png;
  while (out.length > 512 * 1024 && size > 64) {
    size = Math.floor(size * 0.9);
    out = await resize(png, size);
  }
  return out;
}

module.exports = { removeBackground, toEmoji, toSticker };
