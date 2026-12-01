const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');

/**
 * Cấu hình Spam Catch riêng cho từng server, lưu ở data/guilds.json.
 * Được thiết lập bằng lệnh /setup trong mỗi server.
 */
const DATA_DIR = path.resolve(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'guilds.json');

let store = {};
try {
  store = JSON.parse(fs.readFileSync(FILE, 'utf8'));
} catch {
  store = {};
}

function save() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2)); // ghi file tạm rồi đổi tên -> không hỏng file nếu bot tắt giữa chừng
  fs.renameSync(tmp, FILE);
}

function defaults() {
  return {
    enabled: false,
    honeypotChannelId: null,
    adminRoleId: null,
    ticketCategoryId: null,
    logChannelId: null,
    panelMessageId: null,
    language: config.defaultLanguage,
    timeoutMinutes: config.timeoutMinutes,
    purgeMinutes: config.purgeMinutes,
    antispam: { ...config.antispam },
  };
}

/** Cấu hình đầy đủ (đã gộp giá trị mặc định) của một server. */
function get(guildId) {
  const saved = store[guildId] ?? {};
  const d = defaults();
  return { ...d, ...saved, antispam: { ...d.antispam, ...(saved.antispam ?? {}) } };
}

/** Cập nhật một phần cấu hình và lưu file. */
function update(guildId, patch) {
  const cur = store[guildId] ?? {};
  const next = { ...cur, ...patch };
  if (patch.antispam) next.antispam = { ...(cur.antispam ?? {}), ...patch.antispam };
  store[guildId] = next;
  save();
  return get(guildId);
}

function enabledGuildIds() {
  return Object.keys(store).filter((id) => store[id].enabled);
}

// Chuyển cấu hình cũ trong .env (1 server) sang file, chỉ chạy 1 lần
if (config.guildId && config.honeypotChannelId && !store[config.guildId]) {
  store[config.guildId] = {
    enabled: true,
    honeypotChannelId: config.honeypotChannelId,
    adminRoleId: config.adminRoleId,
    ticketCategoryId: config.ticketCategoryId,
    logChannelId: config.logChannelId,
  };
  save();
}

module.exports = { get, update, enabledGuildIds, FILE };
