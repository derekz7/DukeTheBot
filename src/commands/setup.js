const { ChannelType, Colors, EmbedBuilder, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const guildConfig = require('../guildConfig');
const { ensureGuildPanel, removeGuildPanel } = require('../moderation/panel');
const { forGuild, describe, formatDuration, LANGUAGES, t } = require('../i18n');
const logger = require('../logger');

const P = PermissionFlagsBits;
// Tên quyền giữ nguyên tiếng Anh (khớp với tên trong Discord)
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

/** Kiểm tra quyền + thứ tự role. Trả về { errors, warnings } (đã dịch). */
function validate(guild, tr, { channel, category, logChannel }) {
  const me = guild.members.me;
  const errors = [];
  const warnings = [];

  if (!me.permissions.has(P.ModerateMembers)) errors.push(tr('setup.errModerate'));

  const chMissing = missingPerms(channel, me, [P.ViewChannel, P.SendMessages, P.ManageMessages, P.ReadMessageHistory, P.EmbedLinks]);
  if (chMissing.length) errors.push(tr('setup.errChannel', { channel, perms: chMissing.join(', ') }));

  const catMissing = missingPerms(category, me, [P.ViewChannel, P.ManageChannels]);
  if (catMissing.length) errors.push(tr('setup.errCategory', { name: category.name, perms: catMissing.join(', ') }));

  if (logChannel) {
    const logMissing = missingPerms(logChannel, me, [P.ViewChannel, P.SendMessages, P.EmbedLinks]);
    if (logMissing.length) errors.push(tr('setup.errLog', { channel: logChannel, perms: logMissing.join(', ') }));
  }

  // Role nằm trên (hoặc ngang) role cao nhất của bot -> member có role đó sẽ KHÔNG bị timeout được
  const botTop = me.roles.highest.position;
  const above = guild.roles.cache
    .filter((r) => r.id !== guild.id && !r.managed && r.position >= botTop && !r.permissions.has(P.Administrator))
    .sort((a, b) => b.position - a.position);
  if (above.size) {
    const names = above.first(10).map((r) => `\`${r.name}\``).join(', ') + (above.size > 10 ? '…' : '');
    warnings.push(tr('setup.warnRoles', { count: above.size, botRole: me.roles.highest.name, names }));
  }
  if (me.permissions.has(P.Administrator)) warnings.push(tr('setup.warnAdmin'));
  return { errors, warnings };
}

function statusEmbed(cfg, tr) {
  const v = (id, fmt) => (id ? fmt(id) : tr('common.notSet'));
  const as = cfg.antispam;
  return new EmbedBuilder()
    .setColor(cfg.enabled ? Colors.Green : Colors.Grey)
    .setTitle(tr('setup.statusTitle', { on: cfg.enabled }))
    .addFields(
      { name: tr('setup.fHoneypot'), value: v(cfg.honeypotChannelId, (id) => `<#${id}>`), inline: true },
      { name: tr('setup.fAdminRole'), value: v(cfg.adminRoleId, (id) => `<@&${id}>`), inline: true },
      { name: tr('setup.fCategory'), value: v(cfg.ticketCategoryId, (id) => `<#${id}>`), inline: true },
      { name: tr('setup.fLog'), value: v(cfg.logChannelId, (id) => `<#${id}>`), inline: true },
      { name: tr('setup.fTimeout'), value: formatDuration(tr.lang, cfg.timeoutMinutes), inline: true },
      { name: tr('setup.fPurge'), value: formatDuration(tr.lang, cfg.purgeMinutes), inline: true },
      { name: tr('setup.fLanguage'), value: t(cfg.language, 'languageName'), inline: true },
      {
        name: tr('setup.fAntispam'),
        value: as.enabled
          ? tr('setup.antispamOn', { max: as.maxMessages, interval: as.intervalSeconds, dup: as.duplicateLimit })
          : tr('setup.antispamOff'),
      },
    );
}

module.exports = [
  {
    data: describe(new SlashCommandBuilder().setName('setup'), 'cmd.setup')
      .setDefaultMemberPermissions(P.ManageGuild)
      .setDMPermission(false)
      .addSubcommand((s) =>
        describe(s.setName('spamcatch'), 'cmd.setup.spamcatch')
          .addChannelOption((o) =>
            describe(o.setName('channel'), 'cmd.setup.spamcatch.channel').addChannelTypes(ChannelType.GuildText).setRequired(true),
          )
          .addRoleOption((o) => describe(o.setName('admin_role'), 'cmd.setup.spamcatch.admin_role').setRequired(true))
          .addChannelOption((o) =>
            describe(o.setName('ticket_category'), 'cmd.setup.spamcatch.ticket_category')
              .addChannelTypes(ChannelType.GuildCategory)
              .setRequired(true),
          )
          .addChannelOption((o) =>
            describe(o.setName('log_channel'), 'cmd.setup.spamcatch.log_channel').addChannelTypes(ChannelType.GuildText),
          )
          .addIntegerOption((o) =>
            describe(o.setName('timeout_minutes'), 'cmd.setup.spamcatch.timeout_minutes').setMinValue(1).setMaxValue(40320),
          ),
      )
      .addSubcommand((s) =>
        describe(s.setName('antispam'), 'cmd.setup.antispam')
          .addBooleanOption((o) => describe(o.setName('enabled'), 'cmd.setup.antispam.enabled').setRequired(true))
          .addIntegerOption((o) => describe(o.setName('max_messages'), 'cmd.setup.antispam.max_messages').setMinValue(2).setMaxValue(50))
          .addIntegerOption((o) => describe(o.setName('interval_seconds'), 'cmd.setup.antispam.interval_seconds').setMinValue(1).setMaxValue(60))
          .addIntegerOption((o) => describe(o.setName('duplicate_limit'), 'cmd.setup.antispam.duplicate_limit').setMinValue(2).setMaxValue(20)),
      )
      .addSubcommand((s) =>
        describe(s.setName('language'), 'cmd.setup.language').addStringOption((o) =>
          describe(o.setName('lang'), 'cmd.setup.language.lang')
            .setRequired(true)
            // Tên ngôn ngữ luôn viết bằng chính ngôn ngữ đó
            .addChoices(...LANGUAGES.map((l) => ({ name: t(l, 'languageName'), value: l }))),
        ),
      )
      .addSubcommand((s) => describe(s.setName('view'), 'cmd.setup.view'))
      .addSubcommand((s) => describe(s.setName('disable'), 'cmd.setup.disable')),

    async execute(interaction) {
      const { guild } = interaction;
      const sub = interaction.options.getSubcommand();
      const cfg = guildConfig.get(guild.id);
      const tr = forGuild(guild);

      if (sub === 'view') {
        return interaction.reply({ embeds: [statusEmbed(cfg, tr)], ephemeral: true });
      }

      if (sub === 'language') {
        const lang = interaction.options.getString('lang', true);
        await interaction.deferReply({ ephemeral: true });
        const next = guildConfig.update(guild.id, { language: lang });
        const trNew = forGuild(guild); // trả lời bằng ngôn ngữ vừa chọn
        logger.info(guild, 'setup', `${interaction.user.tag} đổi ngôn ngữ sang ${lang}`);
        if (next.enabled) await ensureGuildPanel(guild); // cập nhật bảng cảnh báo sang ngôn ngữ mới
        return interaction.editReply({
          content: `${trNew('setup.languageSet', { name: t(lang, 'languageName') })}\n${trNew('setup.languageCmdNote')}`,
          embeds: [statusEmbed(next, trNew)],
        });
      }

      if (sub === 'disable') {
        await interaction.deferReply({ ephemeral: true });
        await removeGuildPanel(guild, cfg.honeypotChannelId, cfg.panelMessageId);
        const next = guildConfig.update(guild.id, { enabled: false, panelMessageId: null });
        logger.info(guild, 'setup', `${interaction.user.tag} đã TẮT Spam Catch`);
        return interaction.editReply({ content: tr('setup.disabled'), embeds: [statusEmbed(next, tr)] });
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
        const content = next.enabled ? tr('setup.antispamUpdated') : `${tr('setup.antispamUpdated')}\n${tr('setup.antispamNeedsEnable')}`;
        return interaction.reply({ content, embeds: [statusEmbed(next, tr)], ephemeral: true });
      }

      // sub === 'spamcatch'
      await interaction.deferReply({ ephemeral: true });
      const channel = interaction.options.getChannel('channel', true);
      const role = interaction.options.getRole('admin_role', true);
      const category = interaction.options.getChannel('ticket_category', true);
      const logChannel = interaction.options.getChannel('log_channel');
      const timeoutMinutes = interaction.options.getInteger('timeout_minutes');

      const { errors, warnings } = validate(guild, tr, { channel, category, logChannel });
      if (errors.length) {
        logger.warn(guild, 'setup', `${interaction.user.tag} chạy /setup spamcatch THẤT BẠI: ${errors.join(' | ')}`);
        return interaction.editReply(`${tr('setup.notSaved')}\n${errors.map((e) => `• ${e}`).join('\n')}`);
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
        tr('setup.enabled'),
        panel.ok ? tr('setup.panelOk', { channel }) : tr('setup.panelFail', { error: panel.error }),
      ];
      if (warnings.length) lines.push('', tr('setup.notes'), ...warnings.map((w) => `• ${w}`));
      return interaction.editReply({ content: lines.join('\n'), embeds: [statusEmbed(next, tr)] });
    },
  },
];
