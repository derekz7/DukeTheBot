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
const { forGuild } = require('../i18n');

const TOPIC_PREFIX = 'appeal-user:';

/**
 * Luồng ticket:
 *  1. User bị timeout nhận DM có nút "Mở ticket"  (customId appeal:open:<guildId>)
 *  2. Bấm nút -> hiện form giải thích             (customId appeal:modal:<guildId>)
 *  3. Gửi form -> bot tạo kênh riêng CHỈ admin thấy, kèm nút xử lý
 *  4. Admin bấm: Gỡ timeout / Từ chối / Ban / Đóng (customId ticket:<action>:<userId>)
 * Ngôn ngữ: theo server (kể cả khi tương tác trong DM — lấy guildId từ customId).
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
  const tr = forGuild(guildId);
  const modal = new ModalBuilder()
    .setCustomId(`appeal:modal:${guildId}`)
    .setTitle(tr('ticket.modalTitle'))
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('explain')
          .setLabel(tr('ticket.modalLabel'))
          .setPlaceholder(tr('ticket.modalPlaceholder'))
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
  const tr = forGuild(guildId);
  try {
    await interaction.deferReply({ ephemeral: !!interaction.guild });
  } catch (e) {
    logger.error(guildId, 'ticket', `deferReply lỗi (${interaction.user.tag}):`, e.code, e.message);
    return true;
  }
  const guild = await interaction.client.guilds.fetch(guildId).catch(() => null);
  if (!guild) {
    logger.warn(guildId, 'ticket', `Không tìm thấy server ${guildId} khi ${interaction.user.tag} gửi form`);
    return interaction.editReply(tr('ticket.guildNotFound'));
  }

  // force: true -> lấy dữ liệu mới từ Discord. Cache không tự cập nhật trạng thái timeout
  // (bot không dùng intent GuildMembers), nên đọc cache sẽ báo sai "không bị timeout".
  const member = await guild.members.fetch({ user: interaction.user.id, force: true }).catch(() => null);
  if (!member) {
    logger.warn(guild, 'ticket', `${interaction.user.tag} gửi form nhưng không còn trong server`);
    return interaction.editReply(tr('ticket.notInGuild'));
  }
  if (!member.isCommunicationDisabled()) {
    logger.info(guild, 'ticket', `${member.user.tag} gửi form nhưng không bị timeout -> bỏ qua`);
    return interaction.editReply(tr('ticket.notTimedOut'));
  }

  await guild.channels.fetch();
  const existing = findTicket(guild, member.id);
  if (existing) {
    logger.info(guild, 'ticket', `${member.user.tag} đã có ticket #${existing.name} -> không tạo thêm`);
    return interaction.editReply(tr('ticket.alreadyOpen'));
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
      reason: tr('ticket.auditCreate', { tag: member.user.tag }),
    });
  } catch (e) {
    logger.error(guild, 'ticket', `Tạo kênh ticket cho ${member.user.tag} lỗi:`, e);
    return interaction.editReply(tr('ticket.createFailed'));
  }

  const until = Math.floor(member.communicationDisabledUntilTimestamp / 1000);
  const noContent = tr('common.noContent');
  const embed = new EmbedBuilder()
    .setColor(Colors.Blurple)
    .setTitle(tr('ticket.embedTitle'))
    .setDescription(tr('ticket.embedDesc', { member }))
    .setThumbnail(member.user.displayAvatarURL())
    .addFields(
      { name: tr('field.member'), value: `${member} (\`${member.id}\`)`, inline: true },
      { name: tr('ticket.fieldAccount'), value: `<t:${Math.floor(member.user.createdTimestamp / 1000)}:R>`, inline: true },
      { name: tr('ticket.fieldUntil'), value: `<t:${until}:F>`, inline: true },
      { name: tr('ticket.fieldReason'), value: violation?.reason ?? tr('ticket.reasonUnknown') },
      { name: tr('ticket.fieldViolation'), value: truncate(violation?.content, noContent) },
      { name: tr('ticket.fieldExplain'), value: truncate(explain, noContent) },
    )
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`ticket:untimeout:${member.id}`).setLabel(tr('ticket.btnUntimeout')).setEmoji('✅').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`ticket:deny:${member.id}`).setLabel(tr('ticket.btnDeny')).setEmoji('✖️').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`ticket:ban:${member.id}`).setLabel(tr('ticket.btnBan')).setEmoji('🔨').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`ticket:close:${member.id}`).setLabel(tr('ticket.btnClose')).setEmoji('🔒').setStyle(ButtonStyle.Secondary),
  );

  await channel.send({
    content: adminRoleId ? `<@&${adminRoleId}>` : undefined,
    embeds: [embed],
    components: [row],
  });

  logger.info(guild, 'ticket', `Đã tạo ticket #${channel.name} cho ${member.user.tag} (${member.id}). Giải thích: ${explain}`);
  await interaction.editReply(tr('ticket.submitted'));
  return true;
}

async function handleTicketAction(interaction, action, userId) {
  const tr = forGuild(interaction.guild);
  if (!interaction.inGuild() || !isStaff(interaction.member)) {
    return interaction.reply({ content: tr('ticket.adminOnly'), ephemeral: true });
  }

  const { guild, channel } = interaction;
  const member = await guild.members.fetch({ user: userId, force: true }).catch(() => null);
  const staff = interaction.user;
  const user = `<@${userId}>`;
  let resultText;
  let dmText;

  try {
    if (action === 'untimeout') {
      if (member) await member.timeout(null, tr('ticket.auditUntimeout', { staff: staff.tag }));
      resultText = tr('ticket.resUntimeout', { staff, user });
      dmText = tr('ticket.dmAccepted', { guild: guild.name });
    } else if (action === 'deny') {
      resultText = tr('ticket.resDeny', { staff, user });
      dmText = tr('ticket.dmDenied', { guild: guild.name });
    } else if (action === 'ban') {
      await guild.members.ban(userId, { reason: tr('ticket.auditBan', { staff: staff.tag }), deleteMessageSeconds: 86400 });
      resultText = tr('ticket.resBan', { staff, user });
      dmText = null; // đã ban thì không cần DM
    } else if (action === 'close') {
      resultText = tr('ticket.resClose', { staff, user });
      dmText = null;
    } else {
      return interaction.reply({ content: tr('ticket.invalidAction'), ephemeral: true });
    }
  } catch (e) {
    logger.error(guild, 'ticket', `Hành động "${action}" cho ${userId} bởi ${staff.tag} lỗi:`, e);
    return interaction.reply({ content: tr('ticket.error', { error: e.message }), ephemeral: true });
  }

  if (dmText && member) await member.send(dmText).catch(() => {});

  await interaction.update({ components: [] });
  await channel.send(`${resultText}\n${tr('ticket.closingSoon')}`);
  await sendLog(guild, { content: resultText });
  logger.info(guild, 'ticket', `${staff.tag} -> ${action} cho user ${userId} (#${channel.name})`);
  setTimeout(() => channel.delete('Ticket closed').catch(() => {}), 10_000);
  return true;
}

module.exports = { handleComponent };
