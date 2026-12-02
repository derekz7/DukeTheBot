const fs = require('node:fs');
const path = require('node:path');
const util = require('node:util');

/**
 * Ghi log ra file riêng cho từng server:
 *   logs/<guildId>/YYYY-MM-DD.log
 *   logs/_global/YYYY-MM-DD.log   (log không thuộc server nào)
 * Mỗi thư mục server có file _server.txt ghi tên server để dễ nhận biết.
 */
const LOG_DIR = path.resolve(__dirname, '..', 'logs');
const RETENTION_DAYS = Number(process.env.LOG_RETENTION_DAYS) || 30;
const knownGuilds = new Set();

const pad = (n) => String(n).padStart(2, '0');
function stamp(d = new Date()) {
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return { date, time: `${date} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` };
}

/** Nhận Guild object, guildId string hoặc null. */
function resolveGuild(guild) {
  if (!guild) return { id: '_global', name: null };
  if (typeof guild === 'string') return { id: guild, name: null };
  return { id: guild.id, name: guild.name };
}

function write(level, guild, tag, args) {
  const { id, name } = resolveGuild(guild);
  const { date, time } = stamp();
  const text = util.format(...args);
  const line = `[${time}] [${level}] [${tag}] ${text}`;

  (level === 'ERROR' ? console.error : level === 'WARN' ? console.warn : console.log)(
    id === '_global' ? line : `${line}  {${name ?? id}}`,
  );

  try {
    const dir = path.join(LOG_DIR, id);
    if (!knownGuilds.has(id)) {
      fs.mkdirSync(dir, { recursive: true });
      knownGuilds.add(id);
    }
    if (name) fs.writeFileSync(path.join(dir, '_server.txt'), `${name}\n${id}\n`);
    fs.appendFileSync(path.join(dir, `${date}.log`), `${line}\n`);
  } catch (e) {
    console.error('[logger] Không ghi được file log:', e.message);
  }
}

/** Xoá file log cũ hơn RETENTION_DAYS ngày (cả file service-*.log của NSSM nằm ngay trong logs/). */
function cleanup() {
  const cutoff = Date.now() - RETENTION_DAYS * 86_400_000;
  let dirs = [];
  try {
    dirs = fs.readdirSync(LOG_DIR, { withFileTypes: true }).filter((d) => d.isDirectory());
  } catch {
    return;
  }
  for (const dir of [LOG_DIR, ...dirs.map((d) => path.join(LOG_DIR, d.name))]) {
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.log')) continue;
      const file = path.join(dir, f);
      try {
        if (fs.statSync(file).mtimeMs < cutoff) fs.unlinkSync(file);
      } catch {}
    }
  }
}
cleanup();
setInterval(cleanup, 86_400_000).unref();

module.exports = {
  info: (guild, tag, ...args) => write('INFO', guild, tag, args),
  warn: (guild, tag, ...args) => write('WARN', guild, tag, args),
  error: (guild, tag, ...args) => write('ERROR', guild, tag, args),
  LOG_DIR,
};
