const { Colors, EmbedBuilder } = require('discord.js');
const guildConfig = require('../guildConfig');
const logger = require('../logger');

const PANEL_MARKER = 'honeypot-panel'; // footer để nhận diện tin của bot, tránh gửi trùng

function formatDuration(minutes) {
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  const m = minutes % 60;
  return [d && `${d} ngày`, h && `${h} giờ`, m && `${m} phút`].filter(Boolean).join(' ') || '0 phút';
}

function buildPanel(guild, cfg) {
  const embed = new EmbedBuilder()
    .setColor(Colors.Red)
    .setTitle('🚫 KÊNH BẪY SPAM — VUI LÒNG KHÔNG GỬI TIN NHẮN VÀO ĐÂY')
    .setDescription(
      [
        'Kênh này được dùng để **tự động phát hiện tài khoản spam link** (thường là tài khoản bị hack, gửi link lừa đảo vào mọi kênh).',
        '',
        '⚠️ **Bất kỳ tin nhắn nào gửi vào kênh này** sẽ bị xoá và người gửi sẽ **bị timeout tự động** trong ' +
          `**${formatDuration(cfg.timeoutMinutes)}**.`,
        '',
        '**Lỡ gửi nhầm?**',
        '📩 **Kiểm tra tin nhắn riêng (DM) từ bot** — bấm nút **🎫 Mở ticket** trong DM và giải thích, admin sẽ xem xét gỡ timeout cho bạn.',
        `• Không nhận được DM? Hãy bật *"Cho phép tin nhắn trực tiếp từ thành viên server"* (Privacy Settings của server), hoặc liên hệ ${cfg.adminRoleId ? `<@&${cfg.adminRoleId}>` : 'admin'}.`,
      ].join('\n'),
    )
    .setFooter({ text: `${guild.name} • ${PANEL_MARKER}` });

  // Không đặt nút ở đây: người đang bị timeout không bấm được nút trong server.
  return { embeds: [embed], components: [], allowedMentions: { parse: [] } };
}

const isPanel = (m) => m.author.id === m.client.user.id && m.embeds[0]?.footer?.text?.endsWith(PANEL_MARKER);

/** Tìm tin bảng thông báo đã gửi trong kênh (theo ID đã lưu, hoặc tìm trong 50 tin gần nhất). */
async function findPanel(channel, panelMessageId) {
  if (panelMessageId) {
    const m = await channel.messages.fetch(panelMessageId).catch(() => null);
    if (m) return m;
  }
  const recent = await channel.messages.fetch({ limit: 50 }).catch(() => null);
  return recent?.find(isPanel) ?? null;
}

/** Gửi hoặc cập nhật bảng thông báo cho 1 server. Trả về { ok, error }. */
async function ensureGuildPanel(guild) {
  const cfg = guildConfig.get(guild.id);
  if (!cfg.enabled || !cfg.honeypotChannelId) return { ok: false, error: 'Spam Catch chưa bật' };
  try {
    const channel = await guild.channels.fetch(cfg.honeypotChannelId).catch(() => null);
    if (!channel?.isTextBased()) {
      logger.warn(guild, 'panel', `Kênh bẫy ${cfg.honeypotChannelId} không tồn tại hoặc không phải kênh text`);
      return { ok: false, error: 'Kênh bẫy không tồn tại hoặc không phải kênh text' };
    }

    const payload = buildPanel(guild, cfg);
    const existing = await findPanel(channel, cfg.panelMessageId);
    if (existing) {
      await existing.edit(payload);
      if (existing.id !== cfg.panelMessageId) guildConfig.update(guild.id, { panelMessageId: existing.id });
      logger.info(guild, 'panel', `Đã cập nhật bảng thông báo trong #${channel.name}`);
    } else {
      const msg = await channel.send(payload);
      await msg.pin().catch(() => {});
      guildConfig.update(guild.id, { panelMessageId: msg.id });
      logger.info(guild, 'panel', `Đã gửi bảng thông báo vào #${channel.name}`);
    }
    return { ok: true };
  } catch (e) {
    logger.error(guild, 'panel', 'Lỗi:', e.message);
    return { ok: false, error: e.message };
  }
}

/** Xoá bảng thông báo khỏi một kênh (khi tắt hoặc đổi kênh bẫy). */
async function removeGuildPanel(guild, channelId, panelMessageId) {
  if (!channelId) return;
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased()) return;
  const m = await findPanel(channel, panelMessageId);
  if (m) {
    await m.delete().catch(() => {});
    logger.info(guild, 'panel', `Đã xoá bảng thông báo khỏi #${channel.name}`);
  }
}

/** Gọi khi bot khởi động: cập nhật bảng thông báo cho mọi server đã bật Spam Catch. */
async function ensurePanels(client) {
  for (const guildId of guildConfig.enabledGuildIds()) {
    const guild = client.guilds.cache.get(guildId);
    if (guild) await ensureGuildPanel(guild);
  }
}

module.exports = { ensurePanels, ensureGuildPanel, removeGuildPanel, formatDuration };
