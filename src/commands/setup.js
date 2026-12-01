const { ChannelType, Colors, EmbedBuilder, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const guildConfig = require('../guildConfig');
const { ensureGuildPanel, removeGuildPanel, formatDuration } = require('../moderation/panel');
const logger = require('../logger');

const P = PermissionFlagsBits;
const PERM_NAMES = {
  [P.ViewChannel]: 'View Channel',
  [P.SendMessages]: 'Send Messages',
  [P.ManageMessages]: 'Manage Messages',
  [P.ReadMessageHistory]: 'Read Message History',
  [P.EmbedLinks]: 'Embed Links',
  [P.ManageChannels]: 'Manage Channels',
  [P.ModerateMembers]: 'Moderate Members',
};

/** Trả về danh sách quyền bot còn thiếu trong một kênh. */
function missingPerms(channel, me, perms) {
  const has = channel.permissionsFor(me);
  return perms.filter((p) => !has?.has(p)).map((p) => PERM_NAMES[p] ?? String(p));
}

/** Kiểm tra quyền + thứ tự role. Trả về { errors, warnings }. */
function validate(guild, { channel, category, logChannel }) {
  const me = guild.members.me;
  const errors = [];
  const warnings = [];

  if (!me.permissions.has(P.ModerateMembers)) errors.push('Bot thiếu quyền **Moderate Members** (cần để timeout).');

  const chMissing = missingPerms(channel, me, [P.ViewChannel, P.SendMessages, P.ManageMessages, P.ReadMessageHistory, P.EmbedLinks]);
  if (chMissing.length) errors.push(`Kênh bẫy ${channel}: bot thiếu quyền ${chMissing.join(', ')}.`);

  const catMissing = missingPerms(category, me, [P.ViewChannel, P.ManageChannels]);
  if (catMissing.length) errors.push(`Category **${category.name}**: bot thiếu quyền ${catMissing.join(', ')} (cần để tạo ticket).`);

  if (logChannel) {
    const logMissing = missingPerms(logChannel, me, [P.ViewChannel, P.SendMessages, P.EmbedLinks]);
    if (logMissing.length) errors.push(`Kênh log ${logChannel}: bot thiếu quyền ${logMissing.join(', ')}.`);
  }

  // Role nằm trên (hoặc ngang) role cao nhất của bot -> member có role đó sẽ KHÔNG bị timeout được
  const botTop = me.roles.highest.position;
  const above = guild.roles.cache
    .filter((r) => r.id !== guild.id && !r.managed && r.position >= botTop && !r.permissions.has(P.Administrator))
    .sort((a, b) => b.position - a.position);
  if (above.size) {
    const names = above.first(10).map((r) => `\`${r.name}\``).join(', ');
    warnings.push(
      `Có **${above.size} role** nằm trên role của bot (**${me.roles.highest.name}**): ${names}${above.size > 10 ? '…' : ''}.\n` +
        'Thành viên có các role này sẽ **không bị timeout được**. Vào *Server Settings → Roles* kéo role bot lên trên chúng (dưới role admin).',
    );
  }
  if (me.permissions.has(P.Administrator)) {
    warnings.push('Bot đang có quyền **Administrator** — không cần thiết, nên bỏ để an toàn hơn.');
  }
  return { errors, warnings };
}

function describe(cfg) {
  const v = (id, fmt) => (id ? fmt(id) : '*chưa đặt*');
  return new EmbedBuilder()
    .setColor(cfg.enabled ? Colors.Green : Colors.Grey)
    .setTitle(`🪤 Spam Catch: ${cfg.enabled ? 'ĐANG BẬT' : 'ĐANG TẮT'}`)
    .addFields(
      { name: 'Kênh bẫy', value: v(cfg.honeypotChannelId, (id) => `<#${id}>`), inline: true },
      { name: 'Role admin', value: v(cfg.adminRoleId, (id) => `<@&${id}>`), inline: true },
      { name: 'Category ticket', value: v(cfg.ticketCategoryId, (id) => `<#${id}>`), inline: true },
      { name: 'Kênh log', value: v(cfg.logChannelId, (id) => `<#${id}>`), inline: true },
      { name: 'Thời gian timeout', value: formatDuration(cfg.timeoutMinutes), inline: true },
      { name: 'Xoá tin gần đây', value: `${cfg.purgeMinutes} phút`, inline: true },
      {
        name: 'Anti-spam theo tốc độ',
        value: cfg.antispam.enabled
          ? `Bật — ≥${cfg.antispam.maxMessages} tin/${cfg.antispam.intervalSeconds}s hoặc lặp ${cfg.antispam.duplicateLimit} lần`
          : 'Tắt',
      },
    );
}

module.exports = [
  {
    data: new SlashCommandBuilder()
      .setName('setup')
      .setDescription('Cấu hình bot cho server này')
      .setDefaultMemberPermissions(P.ManageGuild)
      .setDMPermission(false)
      .addSubcommand((s) =>
        s
          .setName('spamcatch')
          .setDescription('Bật/cấu hình Spam Catch: kênh bẫy + ticket gỡ timeout')
          .addChannelOption((o) =>
            o.setName('channel').setDescription('Kênh bẫy (ai gửi tin vào đây sẽ bị timeout)').addChannelTypes(ChannelType.GuildText).setRequired(true),
          )
          .addRoleOption((o) => o.setName('admin_role').setDescription('Role admin/mod: xem và xử lý ticket').setRequired(true))
          .addChannelOption((o) =>
            o.setName('ticket_category').setDescription('Category chứa các kênh ticket').addChannelTypes(ChannelType.GuildCategory).setRequired(true),
          )
          .addChannelOption((o) =>
            o.setName('log_channel').setDescription('Kênh log hành động của bot (tuỳ chọn)').addChannelTypes(ChannelType.GuildText),
          )
          .addIntegerOption((o) =>
            o.setName('timeout_minutes').setDescription('Thời gian timeout (phút), mặc định 10080 = 7 ngày').setMinValue(1).setMaxValue(40320),
          ),
      )
      .addSubcommand((s) =>
        s
          .setName('antispam')
          .setDescription('Bật/tắt anti-spam theo tốc độ gửi tin (ngoài kênh bẫy)')
          .addBooleanOption((o) => o.setName('enabled').setDescription('Bật hay tắt').setRequired(true))
          .addIntegerOption((o) => o.setName('max_messages').setDescription('Số tin tối đa trong khoảng thời gian (mặc định 6)').setMinValue(2).setMaxValue(50))
          .addIntegerOption((o) => o.setName('interval_seconds').setDescription('Khoảng thời gian (giây, mặc định 5)').setMinValue(1).setMaxValue(60))
          .addIntegerOption((o) => o.setName('duplicate_limit').setDescription('Số lần lặp cùng nội dung trong 30s (mặc định 4)').setMinValue(2).setMaxValue(20)),
      )
      .addSubcommand((s) => s.setName('view').setDescription('Xem cấu hình hiện tại'))
      .addSubcommand((s) => s.setName('disable').setDescription('Tắt Spam Catch và xoá bảng thông báo trong kênh bẫy')),

    async execute(interaction) {
      const { guild } = interaction;
      const sub = interaction.options.getSubcommand();
      const cfg = guildConfig.get(guild.id);

      if (sub === 'view') {
        return interaction.reply({ embeds: [describe(cfg)], ephemeral: true });
      }

      if (sub === 'disable') {
        await interaction.deferReply({ ephemeral: true });
        await removeGuildPanel(guild, cfg.honeypotChannelId, cfg.panelMessageId);
        const next = guildConfig.update(guild.id, { enabled: false, panelMessageId: null });
        logger.info(guild, 'setup', `${interaction.user.tag} đã TẮT Spam Catch`);
        return interaction.editReply({ content: '⏹️ Đã tắt Spam Catch. Cấu hình vẫn được giữ, chạy lại `/setup spamcatch` để bật.', embeds: [describe(next)] });
      }

      if (sub === 'antispam') {
        const patch = { enabled: interaction.options.getBoolean('enabled', true) };
        const mm = interaction.options.getInteger('max_messages');
        const is = interaction.options.getInteger('interval_seconds');
        const dl = interaction.options.getInteger('duplicate_limit');
        if (mm !== null) patch.maxMessages = mm;
        if (is !== null) patch.intervalSeconds = is;
        if (dl !== null) patch.duplicateLimit = dl;
        const next = guildConfig.update(guild.id, { antispam: patch });
        logger.info(guild, 'setup', `${interaction.user.tag} cập nhật anti-spam: ${JSON.stringify(next.antispam)}`);
        const note = next.enabled ? '' : '\n⚠️ Spam Catch đang tắt — anti-spam chỉ hoạt động sau khi chạy `/setup spamcatch`.';
        return interaction.reply({ content: `✅ Đã cập nhật anti-spam.${note}`, embeds: [describe(next)], ephemeral: true });
      }

      // sub === 'spamcatch'
      await interaction.deferReply({ ephemeral: true });
      const channel = interaction.options.getChannel('channel', true);
      const role = interaction.options.getRole('admin_role', true);
      const category = interaction.options.getChannel('ticket_category', true);
      const logChannel = interaction.options.getChannel('log_channel');
      const timeoutMinutes = interaction.options.getInteger('timeout_minutes');

      const { errors, warnings } = validate(guild, { channel, category, logChannel });
      if (errors.length) {
        return interaction.editReply(`❌ **Chưa lưu cấu hình** — cần sửa:\n${errors.map((e) => `• ${e}`).join('\n')}`);
      }

      // Đổi sang kênh bẫy khác -> xoá bảng thông báo ở kênh cũ
      if (cfg.honeypotChannelId && cfg.honeypotChannelId !== channel.id) {
        await removeGuildPanel(guild, cfg.honeypotChannelId, cfg.panelMessageId);
      }

      const patch = {
        enabled: true,
        honeypotChannelId: channel.id,
        adminRoleId: role.id,
        ticketCategoryId: category.id,
        logChannelId: logChannel?.id ?? null,
        panelMessageId: cfg.honeypotChannelId === channel.id ? cfg.panelMessageId : null,
      };
      if (timeoutMinutes !== null) patch.timeoutMinutes = timeoutMinutes;
      const next = guildConfig.update(guild.id, patch);
      logger.info(
        guild,
        'setup',
        `${interaction.user.tag} BẬT Spam Catch: kênh #${channel.name}, role ${role.name}, category ${category.name}, log ${logChannel?.name ?? '-'}, timeout ${next.timeoutMinutes}p`,
      );

      const panel = await ensureGuildPanel(guild);
      const lines = [
        '✅ **Đã bật Spam Catch** cho server này.',
        panel.ok ? `📌 Đã gửi/cập nhật bảng cảnh báo trong ${channel}.` : `⚠️ Không gửi được bảng cảnh báo: ${panel.error}`,
      ];
      if (warnings.length) lines.push('', '**Lưu ý:**', ...warnings.map((w) => `• ${w}`));
      return interaction.editReply({ content: lines.join('\n'), embeds: [describe(next)] });
    },
  },
];
