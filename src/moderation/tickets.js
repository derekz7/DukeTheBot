const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  Colors,
  EmbedBuilder,
  ModalBuilder,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');
const guildConfig = require('../guildConfig');
const { isStaff, sendLog, truncate } = require('../utils');
const { getViolation } = require('./punish');
const logger = require('../logger');

const TOPIC_PREFIX = 'appeal-user:';

/**
 * Luồng ticket:
 *  1. User bị timeout nhận DM có nút "Mở ticket"  (customId appeal:open:<guildId>)
 *  2. Bấm nút -> hiện form giải thích             (customId appeal:modal:<guildId>)
 *  3. Gửi form -> bot tạo kênh riêng CHỈ admin thấy, kèm nút xử lý
 *  4. Admin bấm: Gỡ timeout / Từ chối / Ban        (customId ticket:<action>:<userId>)
 */
async function handleComponent(interaction) {
  const [scope, action, id] = interaction.customId.split(':');
  // Nút trong DM không có guild -> lấy guildId từ customId (appeal:*:<guildId>)
  const guildRef = interaction.guild ?? (scope === 'appeal' ? id : null);
  logger.info(
    guildRef,
    'ticket',
    `${interaction.isModalSubmit() ? 'modal' : 'button'} ${interaction.customId} từ ${interaction.user.tag} (${interaction.user.id})` +
      ` (${interaction.guild ? 'trong server' : 'DM'}, trễ ${Date.now() - interaction.createdTimestamp}ms)`,
  );
  if (scope === 'appeal' && action === 'open' && interaction.isButton()) return showAppealModal(interaction, id);
  if (scope === 'appeal' && action === 'modal' && interaction.isModalSubmit()) return createTicket(interaction, id);
  if (scope === 'ticket' && interaction.isButton()) return handleTicketAction(interaction, action, id);
  return false;
}

async function showAppealModal(interaction, guildId) {
  const modal = new ModalBuilder()
    .setCustomId(`appeal:modal:${guildId}`)
    .setTitle('Yêu cầu gỡ timeout')
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('explain')
          .setLabel('Chuyện gì đã xảy ra?')
          .setPlaceholder('VD: Mình bấm nhầm kênh, không cố ý spam...')
          .setStyle(TextInputStyle.Paragraph)
          .setMinLength(5)
          .setMaxLength(1000)
          .setRequired(true),
      ),
    );
  await interaction.showModal(modal);
  return true;
}

function findTicket(guild, userId) {
  return guild.channels.cache.find(
    (c) => c.type === ChannelType.GuildText && c.topic === `${TOPIC_PREFIX}${userId}`,
  );
}

async function createTicket(interaction, guildId) {
  try {
    await interaction.deferReply({ ephemeral: !!interaction.guild });
  } catch (e) {
    logger.error(guildId, 'ticket', `deferReply lỗi (${interaction.user.tag}):`, e.code, e.message);
    return true;
  }
  const guild = await interaction.client.guilds.fetch(guildId).catch(() => null);
  if (!guild) {
    logger.warn(guildId, 'ticket', `Không tìm thấy server ${guildId} khi ${interaction.user.tag} gửi form`);
    return interaction.editReply('❌ Không tìm thấy server.');
  }

  // force: true -> lấy dữ liệu mới từ Discord. Cache không tự cập nhật trạng thái timeout
  // (bot không dùng intent GuildMembers), nên đọc cache sẽ báo sai "không bị timeout".
  const member = await guild.members.fetch({ user: interaction.user.id, force: true }).catch(() => null);
  if (!member) {
    logger.warn(guild, 'ticket', `${interaction.user.tag} gửi form nhưng không còn trong server`);
    return interaction.editReply('❌ Bạn không còn ở trong server.');
  }
  if (!member.isCommunicationDisabled()) {
    logger.info(guild, 'ticket', `${member.user.tag} gửi form nhưng không bị timeout -> bỏ qua`);
    return interaction.editReply('✅ Bạn hiện không bị timeout.');
  }

  await guild.channels.fetch();
  const existing = findTicket(guild, member.id);
  if (existing) {
    logger.info(guild, 'ticket', `${member.user.tag} đã có ticket #${existing.name} -> không tạo thêm`);
    return interaction.editReply('ℹ️ Bạn đã có một ticket đang chờ xử lý. Vui lòng đợi admin.');
  }

  const explain = interaction.fields.getTextInputValue('explain');
  const violation = getViolation(guild.id, member.id);
  const { adminRoleId, ticketCategoryId } = guildConfig.get(guild.id);

  const overwrites = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    {
      id: interaction.client.user.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.EmbedLinks,
        PermissionFlagsBits.ManageChannels,
        PermissionFlagsBits.ReadMessageHistory,
      ],
    },
  ];
  if (adminRoleId) {
    overwrites.push({
      id: adminRoleId,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory],
    });
  }

  const safeName = member.user.username.toLowerCase().replace(/[^a-z0-9-_]/g, '').slice(0, 80) || member.id;
  let channel;
  try {
    channel = await guild.channels.create({
      name: `appeal-${safeName}`,
      type: ChannelType.GuildText,
      parent: ticketCategoryId ?? undefined,
      topic: `${TOPIC_PREFIX}${member.id}`,
      permissionOverwrites: overwrites,
      reason: `Ticket gỡ timeout của ${member.user.tag}`,
    });
  } catch (e) {
    logger.error(guild, 'ticket', `Tạo kênh ticket cho ${member.user.tag} lỗi:`, e);
    return interaction.editReply('❌ Không tạo được ticket, vui lòng liên hệ admin bằng cách khác.');
  }

  const until = Math.floor(member.communicationDisabledUntilTimestamp / 1000);
  const embed = new EmbedBuilder()
    .setColor(Colors.Blurple)
    .setTitle('🎫 Yêu cầu gỡ timeout')
    .setDescription(
      [
        `Ticket được mở bởi ${member}. Vui lòng xem thông tin bên dưới và chọn cách xử lý:`,
        '• **Gỡ timeout** — chấp nhận, gỡ timeout và đóng ticket',
        '• **Từ chối & đóng** — giữ nguyên timeout, báo cho thành viên',
        '• **Ban** — ban tài khoản (dùng cho tài khoản spam/bị hack)',
        '• **Đóng ticket** — đóng mà không làm gì thêm',
      ].join('\n'),
    )
    .setThumbnail(member.user.displayAvatarURL())
    .addFields(
      { name: 'Thành viên', value: `${member} (\`${member.id}\`)`, inline: true },
      { name: 'Tài khoản tạo', value: `<t:${Math.floor(member.user.createdTimestamp / 1000)}:R>`, inline: true },
      { name: 'Timeout tới', value: `<t:${until}:F>`, inline: true },
      { name: 'Lý do timeout', value: violation?.reason ?? '*(không rõ — có thể bot đã restart)*' },
      { name: 'Tin nhắn vi phạm', value: truncate(violation?.content) },
      { name: 'Giải thích của thành viên', value: truncate(explain) },
    )
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`ticket:untimeout:${member.id}`).setLabel('Gỡ timeout').setEmoji('✅').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`ticket:deny:${member.id}`).setLabel('Từ chối & đóng').setEmoji('✖️').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`ticket:ban:${member.id}`).setLabel('Ban').setEmoji('🔨').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`ticket:close:${member.id}`).setLabel('Đóng ticket').setEmoji('🔒').setStyle(ButtonStyle.Secondary),
  );

  await channel.send({
    content: adminRoleId ? `<@&${adminRoleId}>` : undefined,
    embeds: [embed],
    components: [row],
  });

  logger.info(guild, 'ticket', `Đã tạo ticket #${channel.name} cho ${member.user.tag} (${member.id}). Giải thích: ${explain}`);
  await interaction.editReply('✅ Đã gửi yêu cầu. Admin sẽ xem xét và bạn sẽ nhận được thông báo qua DM.');
  return true;
}

async function handleTicketAction(interaction, action, userId) {
  if (!interaction.inGuild() || !isStaff(interaction.member)) {
    return interaction.reply({ content: '❌ Chỉ admin mới dùng được nút này.', ephemeral: true });
  }

  const { guild, channel } = interaction;
  const member = await guild.members.fetch({ user: userId, force: true }).catch(() => null);
  const staff = interaction.user;
  let resultText;
  let dmText;

  try {
    if (action === 'untimeout') {
      if (member) await member.timeout(null, `Gỡ timeout bởi ${staff.tag} qua ticket`);
      resultText = `✅ ${staff} đã **gỡ timeout** cho <@${userId}>.`;
      dmText = `✅ Yêu cầu của bạn tại **${guild.name}** đã được chấp nhận, timeout đã được gỡ.`;
    } else if (action === 'deny') {
      resultText = `✖️ ${staff} đã **từ chối** yêu cầu của <@${userId}>.`;
      dmText = `✖️ Yêu cầu gỡ timeout của bạn tại **${guild.name}** đã bị từ chối.`;
    } else if (action === 'ban') {
      await guild.members.ban(userId, { reason: `Ban bởi ${staff.tag} qua ticket`, deleteMessageSeconds: 86400 });
      resultText = `🔨 ${staff} đã **ban** <@${userId}>.`;
      dmText = null; // đã ban thì không cần DM
    } else if (action === 'close') {
      resultText = `🔒 ${staff} đã **đóng** ticket của <@${userId}>.`;
      dmText = null;
    } else {
      return interaction.reply({ content: 'Hành động không hợp lệ.', ephemeral: true });
    }
  } catch (e) {
    logger.error(guild, 'ticket', `Hành động "${action}" cho ${userId} bởi ${staff.tag} lỗi:`, e);
    return interaction.reply({ content: `❌ Lỗi: ${e.message}`, ephemeral: true });
  }

  if (dmText && member) await member.send(dmText).catch(() => {});

  await interaction.update({ components: [] });
  await channel.send(`${resultText}\nKênh sẽ bị xoá sau 10 giây.`);
  await sendLog(guild, { content: resultText });
  logger.info(guild, 'ticket', `${staff.tag} -> ${action} cho user ${userId} (#${channel.name})`);
  setTimeout(() => channel.delete('Ticket đã xử lý').catch(() => {}), 10_000);
  return true;
}

module.exports = { handleComponent };
