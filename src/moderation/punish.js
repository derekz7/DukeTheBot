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
const { forGuild, formatDuration } = require('../i18n');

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

  const tr = forGuild(guild);

  if (!member.moderatable) {
    logger.warn(guild, 'punish', `Không thể timeout ${member.user.tag} (${member.id}) — role cao hơn bot. Lý do: ${reason}`);
    await sendLog(guild, { content: tr('punish.cannotTimeout', { member, reason }) });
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
    .setTitle(tr('punish.dmTitle', { guild: guild.name }))
    .setDescription(tr('punish.dmBody', { reason, until }));
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`appeal:open:${guild.id}`)
      .setLabel(tr('punish.openTicket'))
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
        .setTitle(tr('punish.logTitle'))
        .addFields(
          { name: tr('field.member'), value: `${member} (\`${member.id}\`)`, inline: true },
          { name: tr('field.duration'), value: formatDuration(tr.lang, timeoutMinutes), inline: true },
          { name: tr('field.reason'), value: reason },
          { name: tr('field.content'), value: truncate(message?.content, tr('common.noContent')) },
          { name: tr('field.purged'), value: tr('punish.purgedValue', { count: purged }), inline: true },
          { name: tr('field.dm'), value: dmOk ? tr('punish.dmSent') : tr('punish.dmBlocked'), inline: true },
        )
        .setTimestamp(),
    ],
  });

  return true;
}

module.exports = { punishSpammer, getViolation };
