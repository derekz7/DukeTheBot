const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { sendLog } = require('../utils');
const { forGuild, describe, formatDuration } = require('../i18n');

module.exports = [
  {
    data: describe(new SlashCommandBuilder().setName('timeout'), 'cmd.timeout')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .setDMPermission(false)
      .addUserOption((o) => describe(o.setName('user'), 'cmd.timeout.user').setRequired(true))
      .addIntegerOption((o) => describe(o.setName('minutes'), 'cmd.timeout.minutes').setMinValue(1).setMaxValue(40320).setRequired(true))
      .addStringOption((o) => describe(o.setName('reason'), 'cmd.timeout.reason')),
    async execute(interaction) {
      const tr = forGuild(interaction.guild);
      const member = interaction.options.getMember('user');
      const minutes = interaction.options.getInteger('minutes', true);
      const reason = interaction.options.getString('reason') ?? tr('mod.noReason');
      const duration = formatDuration(tr.lang, minutes);
      if (!member) return interaction.reply({ content: tr('mod.memberNotFound'), ephemeral: true });
      if (!member.moderatable) return interaction.reply({ content: tr('mod.cannotTimeout'), ephemeral: true });
      await member.timeout(minutes * 60_000, tr('mod.timeoutAudit', { reason, staff: interaction.user.tag }));
      await sendLog(interaction.guild, { content: tr('mod.timeoutLog', { staff: interaction.user, member, duration, reason }) });
      return interaction.reply(tr('mod.timeoutDone', { member, duration, reason }));
    },
  },
  {
    data: describe(new SlashCommandBuilder().setName('untimeout'), 'cmd.untimeout')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .setDMPermission(false)
      .addUserOption((o) => describe(o.setName('user'), 'cmd.timeout.user').setRequired(true)),
    async execute(interaction) {
      const tr = forGuild(interaction.guild);
      const member = interaction.options.getMember('user');
      if (!member) return interaction.reply({ content: tr('mod.memberNotFound'), ephemeral: true });
      if (!member.isCommunicationDisabled()) return interaction.reply({ content: tr('mod.notTimedOut'), ephemeral: true });
      await member.timeout(null, tr('mod.untimeoutAudit', { staff: interaction.user.tag }));
      await sendLog(interaction.guild, { content: tr('mod.untimeoutLog', { staff: interaction.user, member }) });
      return interaction.reply(tr('mod.untimeoutDone', { member }));
    },
  },
  {
    data: describe(new SlashCommandBuilder().setName('clear'), 'cmd.clear')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .setDMPermission(false)
      .addIntegerOption((o) => describe(o.setName('amount'), 'cmd.clear.amount').setMinValue(1).setMaxValue(100).setRequired(true))
      .addUserOption((o) => describe(o.setName('user'), 'cmd.clear.user')),
    async execute(interaction) {
      const tr = forGuild(interaction.guild);
      const amount = interaction.options.getInteger('amount', true);
      const user = interaction.options.getUser('user');
      await interaction.deferReply({ ephemeral: true });
      let messages = await interaction.channel.messages.fetch({ limit: 100 });
      if (user) messages = messages.filter((m) => m.author.id === user.id);
      const toDelete = [...messages.values()].slice(0, amount);
      // Bulk delete only accepts messages < 14 days old (minus a margin); older ones must go one by one (slower, rate limited)
      const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000 + 60_000;
      const recent = toDelete.filter((m) => m.createdTimestamp > cutoff);
      const old = toDelete.filter((m) => m.createdTimestamp <= cutoff);
      let count = recent.length ? (await interaction.channel.bulkDelete(recent, true)).size : 0;
      if (old.length) await interaction.editReply(tr('mod.clearingOld', { count: old.length }));
      for (const m of old) {
        // System messages (joins, pins...) can't be deleted; skip them
        if (await m.delete().then(() => true, () => false)) count++;
      }
      return interaction.editReply(tr('mod.cleared', { count }));
    },
  },
];
