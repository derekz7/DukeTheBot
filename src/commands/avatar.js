const { EmbedBuilder, SlashCommandBuilder } = require('discord.js');
const { forGuild, describe } = require('../i18n');

module.exports = [
  {
    data: describe(new SlashCommandBuilder().setName('avatar'), 'cmd.avatar')
      .addUserOption((o) => describe(o.setName('user'), 'cmd.avatar.user').setRequired(true)),
    async execute(interaction) {
      const tr = forGuild(interaction.guild);
      const user = interaction.options.getUser('user', true);
      // Prefer the per-server avatar when the user is a member here.
      const url = (interaction.options.getMember('user') ?? user).displayAvatarURL({ size: 4096 });
      const embed = new EmbedBuilder()
        .setTitle(tr('avatar.title', { name: user.displayName }))
        .setURL(url)
        .setImage(url);
      return interaction.reply({ embeds: [embed] });
    },
  },
];
