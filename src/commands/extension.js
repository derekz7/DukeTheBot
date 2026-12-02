const { ActionRowBuilder, ButtonBuilder, ButtonStyle, Colors, EmbedBuilder, SlashCommandBuilder } = require('discord.js');
const { forGuild, describe } = require('../i18n');

// DF Auto Redeem extension (repo AutoRedeemGiftCode). The "latest" link always points to the newest release.
const REPO = 'https://github.com/derekz7/AutoRedeemGiftCode';
const DOWNLOAD = `${REPO}/releases/latest/download/df-auto-redeem.zip`;

module.exports = [
  {
    data: describe(new SlashCommandBuilder().setName('extension'), 'cmd.extension'),
    async execute(interaction) {
      const tr = forGuild(interaction.guild);
      const embed = new EmbedBuilder()
        .setColor(Colors.Green)
        .setTitle(tr('ext.title'))
        .setURL(REPO)
        .setDescription(tr('ext.body'));
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(DOWNLOAD).setLabel(tr('ext.download')).setEmoji('⬇️'),
        new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(REPO).setLabel('GitHub'),
      );
      return interaction.reply({ embeds: [embed], components: [row] });
    },
  },
];
