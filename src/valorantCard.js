const { createCanvas, loadImage } = require('@napi-rs/canvas');

// Flashback-like stat card: player card art on the left, rank + 2x3 stat tiles on the right.
const W = 1000;
const H = 640;
const ART_W = 268; // playercards largeart is 268x640, drawn 1:1
const BG = '#0f1923';
const RED = '#ff4655';
const FONT = 'Bahnschrift, "Segoe UI", Arial, sans-serif'; // Bahnschrift ~ Valorant's DIN look (Windows font)

async function fetchImage(url) {
  if (!url) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    return await loadImage(Buffer.from(await res.arrayBuffer()));
  } catch {
    return null; // card is still drawn without this image
  }
}

/** Shrink the font until text fits maxWidth. */
function fitText(ctx, text, x, y, maxWidth, size, weight = 'bold') {
  let px = size;
  do ctx.font = `${weight} ${px}px ${FONT}`;
  while (ctx.measureText(text).width > maxWidth && --px > 10);
  ctx.fillText(text, x, y);
}

/**
 * @param {object} o
 * @param {string} [o.artUrl] player card largeart
 * @param {string} [o.rankIconUrl]
 * @param {string} o.riotId
 * @param {string} o.rank   e.g. "Diamond 2 · 45 RR (+18)"
 * @param {string} o.sub    e.g. "Peak: Ascendant 1 · Level 120 · AP"
 * @param {{label: string, value: string, rows?: {name: string, wins: number, games: number}[], style?: 'flex'|'grind'}[]} o.tiles
 *   6 tiles, row by row; a tile with `rows` draws them as a small table instead of `value`
 * @param {string} [o.note] small caption under the tiles
 * @returns {Promise<Buffer>} PNG
 */
async function renderCard(o) {
  const [art, icon] = await Promise.all([fetchImage(o.artUrl), fetchImage(o.rankIconUrl)]);
  const c = createCanvas(W, H);
  const ctx = c.getContext('2d');
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, W, H);

  if (art) ctx.drawImage(art, 0, 0, ART_W, H);
  ctx.fillStyle = RED;
  ctx.fillRect(ART_W, 0, 6, H);

  const x0 = ART_W + 40;
  const textX = icon ? x0 + 100 : x0;
  if (icon) ctx.drawImage(icon, x0, 32, 84, 84);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ece8e1';
  fitText(ctx, o.riotId, textX, 60, W - textX - 30, 26, 'normal');
  ctx.fillStyle = RED;
  fitText(ctx, o.rank.toUpperCase(), textX, 102, W - textX - 30, 40);
  ctx.fillStyle = '#8b978f';
  fitText(ctx, o.sub, x0, 150, W - x0 - 30, 20, 'normal');

  const gap = 16;
  const tileW = (W - x0 - 30 - gap) / 2;
  const rowH = [110, 110, 160]; // last row taller so the role table has room
  o.tiles.forEach((t, i) => {
    const row = Math.floor(i / 2);
    const x = x0 + (i % 2) * (tileW + gap);
    const y = 180 + rowH.slice(0, row).reduce((s, h) => s + h + gap, 0);
    const tileH = rowH[row];
    const fill = t.style === 'flex' ? RED : t.style === 'grind' ? '#ece8e1' : '#1b2733';
    const ink = t.style === 'grind' ? BG : '#ffffff';
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, tileW, tileH);
    ctx.fillStyle = t.style ? BG : RED; // accent stripe
    ctx.fillRect(x, y, 4, tileH);
    ctx.textAlign = 'center';
    ctx.fillStyle = ink;
    if (t.rows?.length) {
      // Table columns: role | win-rate bar | wins/games | win %
      fitText(ctx, t.label.toUpperCase(), x + tileW / 2, y + 28, tileW - 24, 18);
      const barX = x + 152;
      const barW = tileW - 152 - 112;
      t.rows.slice(0, 4).forEach(({ name, wins, games }, r) => {
        const ry = y + 62 + r * 28;
        ctx.fillStyle = ink;
        ctx.textAlign = 'left';
        fitText(ctx, name.toUpperCase(), x + 18, ry, 118, 20);
        ctx.fillStyle = 'rgba(15, 25, 35, 0.15)';
        ctx.fillRect(barX, ry - 13, barW, 10);
        ctx.fillStyle = RED;
        ctx.fillRect(barX, ry - 13, (barW * wins) / games, 10);
        ctx.fillStyle = ink;
        ctx.textAlign = 'right';
        fitText(ctx, `${wins}/${games}`, x + tileW - 68, ry, 40, 20, 'normal');
        fitText(ctx, `${Math.round((wins / games) * 100)}%`, x + tileW - 14, ry, 54, 20);
      });
    } else {
      fitText(ctx, t.label.toUpperCase(), x + tileW / 2, y + 32, tileW - 24, 18);
      fitText(ctx, t.value.toUpperCase(), x + tileW / 2, y + tileH / 2 + 34, tileW - 24, 50);
    }
    ctx.textAlign = 'left';
  });

  if (o.note) {
    ctx.fillStyle = '#8b978f';
    ctx.textAlign = 'center';
    fitText(ctx, o.note.toUpperCase(), (x0 + W - 30) / 2, H - 22, W - x0 - 30, 18, 'normal');
  }

  return c.encode('png');
}

module.exports = { renderCard };
