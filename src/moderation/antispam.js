const guildConfig = require('../guildConfig');
const { isStaff } = require('../utils');
const { punishSpammer } = require('./punish');
const logger = require('../logger');
const { forGuild } = require('../i18n');

const DUPLICATE_WINDOW_MS = 30_000;
const history = new Map(); // `${guildId}:${userId}` -> [{ ts, content }]

/** Xử lý mỗi tin nhắn trong server. */
async function handleMessage(message) {
  if (!message.inGuild() || message.author.id === message.client.user.id) return;

  // Server chưa /setup spamcatch -> không làm gì
  const cfg = guildConfig.get(message.guildId);
  if (!cfg.enabled) return;

  // 1) Kênh bẫy: xoá ngay, timeout
  if (cfg.honeypotChannelId && message.channelId === cfg.honeypotChannelId) {
    await handleHoneypot(message);
    return;
  }

  if (message.author.bot) return;
  const member = message.member;
  if (!member || isStaff(member)) return;

  // 2) Anti-spam theo tốc độ / nội dung trùng lặp
  const as = cfg.antispam;
  if (!as.enabled) return;

  const key = `${message.guildId}:${member.id}`;
  const now = Date.now();
  const list = (history.get(key) ?? []).filter((e) => now - e.ts < DUPLICATE_WINDOW_MS);
  list.push({ ts: now, content: message.content.trim().toLowerCase() });
  history.set(key, list);

  const recent = list.filter((e) => now - e.ts < as.intervalSeconds * 1000);
  const dupes = message.content.trim()
    ? list.filter((e) => e.content === list[list.length - 1].content).length
    : 0;

  // Lý do được dịch theo ngôn ngữ server (hiện trong DM, ticket, kênh log, audit log)
  const tr = forGuild(message.guild);
  let reason = null;
  if (recent.length >= as.maxMessages) {
    reason = tr('reason.rate', { count: recent.length, seconds: as.intervalSeconds });
  } else if (dupes >= as.duplicateLimit) {
    reason = tr('reason.duplicate', { count: dupes });
  }

  if (reason) {
    history.delete(key);
    await punishSpammer(member, reason, message);
  }
}

async function handleHoneypot(message) {
  // Xoá NGAY trước mọi xử lý khác để link spam không kịp hiển thị lâu
  await message.delete().catch((e) => logger.warn(message.guild, 'honeypot', 'Không xoá được tin:', e.message));

  const { member, author } = message;
  logger.info(
    message.guild,
    'honeypot',
    `Tin nhắn từ ${author.tag} (${author.id}) đã bị xoá. Nội dung: ${JSON.stringify(message.content)}`,
  );

  // Không gửi thông báo vào kênh bẫy — kết quả chỉ ghi vào file log + kênh log
  if (author.bot || !member) {
    logger.info(message.guild, 'honeypot', `${author.tag} là bot/webhook -> chỉ xoá, không timeout`);
    return;
  }
  if (isStaff(member)) {
    logger.info(message.guild, 'honeypot', `${author.tag} là admin/mod -> chỉ xoá, không timeout`);
    return;
  }

  await punishSpammer(member, forGuild(message.guild)('reason.honeypot'), message);
}

// Dọn bộ nhớ định kỳ
setInterval(() => {
  const now = Date.now();
  for (const [key, list] of history) {
    if (!list.some((e) => now - e.ts < DUPLICATE_WINDOW_MS)) history.delete(key);
  }
}, 60_000).unref();

module.exports = { handleMessage };
