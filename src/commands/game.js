const { ActionRowBuilder, ButtonBuilder, ButtonStyle, Colors, EmbedBuilder, SlashCommandBuilder } = require('discord.js');
const { forGuild, describe } = require('../i18n');

// The owner's browser game, hosted on Render.
const URL = 'https://cyber-liquid-tubes.onrender.com';

module.exports = [
  {
    data: describe(new SlashCommandBuilder().setName('game'), 'cmd.game'),
    async execute(interaction) {
      const tr = forGuild(interaction.guild);
      const embed = new EmbedBuilder()
        .setColor(Colors.Aqua)
        .setTitle('🧪 Cyber Liquid Tubes')
        .setURL(URL)
        .setDescription(tr('game.body'))
        .setFooter({ text: tr('game.credit') });
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(URL).setLabel(tr('game.play')).setEmoji('🎮'),
      );
      return interaction.reply({ embeds: [embed], components: [row] });
    },
  },
];
