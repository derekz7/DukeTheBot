const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  Colors,
} = require('discord.js');
const guildConfig = require('../guildConfig');
const { isStaff, sendLog, truncate } = require('../utils');
const logger = require('../logger');

/**
 * Lưu thông tin vi phạm gần nhất (để hiển thị trong ticket).
 * Lưu trong RAM: restart bot sẽ mất, nhưng timeout trên Discord vẫn giữ nguyên.
 */
const violations = new Map(); // key `${guildId}:${userId}` -> { reason, content, channelId, at }

function getViolation(guildId, userId) {
  return violations.get(`${guildId}:${userId}`) ?? null;
}

/** Xoá tin nhắn gần đây của user trong các kênh text (dựa trên cache tin nhắn). */
async function purgeRecentMessages(guild, userId) {
  const since = Date.now() - guildConfig.get(guild.id).purgeMinutes * 60_000;
  let deleted = 0;
  for (const channel of guild.channels.cache.values()) {
    if (!channel.isTextBased() || !channel.messages) continue;
    const msgs = channel.messages.cache.filter(
      (m) => m.author?.id === userId && m.createdTimestamp >= since && m.deletable,
    );
    if (!msgs.size) continue;
    try {
      const res = await channel.bulkDelete(msgs, true);
      deleted += res.size;
    } catch (e) {
      logger.warn(guild, 'purge', `#${channel.name}:`, e.message);
    }
  }
  return deleted;
}

/**
 * Timeout một member vì spam, xoá tin nhắn gần đây, DM hướng dẫn mở ticket, ghi log.
 * @param {import('discord.js').GuildMember} member
 * @param {string} reason
 * @param {import('discord.js').Message} [message] tin nhắn bằng chứng
 */
async function punishSpammer(member, reason, message) {
  const { guild } = member;
  const { timeoutMinutes } = guildConfig.get(guild.id);

  if (member.user.bot || isStaff(member)) return false;
  if (member.isCommunicationDisabled()) return false; // đã bị timeout, tránh xử lý lặp

  if (!member.moderatable) {
    logger.warn(guild, 'punish', `Không thể timeout ${member.user.tag} (${member.id}) — role cao hơn bot. Lý do: ${reason}`);
    await sendLog(guild, {
      content: `⚠️ Không thể timeout ${member} (role của bot thấp hơn hoặc thiếu quyền). Lý do: ${reason}`,
    });
    return false;
  }

  violations.set(`${guild.id}:${member.id}`, {
    reason,
    content: message?.content ?? null,
    channelId: message?.channelId ?? null,
    at: Date.now(),
  });

  if (message) await message.delete().catch(() => {}); // xoá trước, nếu đã xoá rồi thì bỏ qua

  try {
    await member.timeout(timeoutMinutes * 60_000, reason);
  } catch (e) {
    logger.error(guild, 'punish', `Timeout ${member.user.tag} (${member.id}) lỗi:`, e);
    return false;
  }

  const purged = await purgeRecentMessages(guild, member.id);

  // DM người dùng kèm nút mở ticket. Người bị timeout không tương tác được trong server,
  // nhưng vẫn bấm nút trong DM được -> đây là kênh duy nhất để họ kháng cáo.
  const until = Math.floor((Date.now() + timeoutMinutes * 60_000) / 1000);
  const dmEmbed = new EmbedBuilder()
    .setColor(Colors.Orange)
    .setTitle(`Bạn đã bị timeout tại ${guild.name}`)
    .setDescription(
      [
        `**Lý do:** ${reason}`,
        `**Hết hạn:** <t:${until}:F> (<t:${until}:R>)`,
        '',
        'Nếu đây là nhầm lẫn, bấm **Mở ticket** bên dưới và giải thích. Admin sẽ xem xét và gỡ timeout cho bạn.',
      ].join('\n'),
    );
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`appeal:open:${guild.id}`)
      .setLabel('Mở ticket')
      .setEmoji('🎫')
      .setStyle(ButtonStyle.Primary),
  );

  let dmOk = true;
  try {
    await member.send({ embeds: [dmEmbed], components: [row] });
  } catch {
    dmOk = false;
  }

  logger.info(
    guild,
    'punish',
    `TIMEOUT ${member.user.tag} (${member.id}) ${timeoutMinutes} phút | Lý do: ${reason}` +
      ` | Kênh: ${message?.channel?.name ?? '?'} | Xoá ${purged} tin | DM: ${dmOk ? 'ok' : 'bị chặn'}` +
      ` | Nội dung: ${JSON.stringify(message?.content ?? '')}`,
  );

  await sendLog(guild, {
    embeds: [
      new EmbedBuilder()
        .setColor(Colors.Red)
        .setTitle('🔇 Auto timeout')
        .addFields(
          { name: 'Thành viên', value: `${member} (\`${member.id}\`)`, inline: true },
          { name: 'Thời gian', value: `${timeoutMinutes} phút`, inline: true },
          { name: 'Lý do', value: reason },
          { name: 'Nội dung', value: truncate(message?.content) },
          { name: 'Đã xoá', value: `${purged} tin nhắn`, inline: true },
          { name: 'DM', value: dmOk ? '✅ Đã gửi' : '❌ User chặn DM', inline: true },
        )
        .setTimestamp(),
    ],
  });

  return true;
}

module.exports = { punishSpammer, getViolation };
