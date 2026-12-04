const { ActionRowBuilder, ButtonBuilder, ButtonStyle, Colors, EmbedBuilder, SlashCommandBuilder } = require('discord.js');
const { forGuild, describe } = require('../i18n');

// The owner's browser games, hosted on Render. draft: shows a "(draft)" tag.
const GAMES = [
  { name: 'Minigame Arena', emoji: '🏟️', url: 'https://minigame-arena.onrender.com' },
  { name: 'Cyber Liquid Tubes', emoji: '🧪', url: 'https://cyber-liquid-tubes.onrender.com', draft: true },
];

module.exports = [
  {
    data: describe(new SlashCommandBuilder().setName('game'), 'cmd.game'),
    async execute(interaction) {
      const tr = forGuild(interaction.guild);
      const label = (g) => (g.draft ? `${g.name} ${tr('game.draft')}` : g.name);
      const list = GAMES.map((g) => `${g.emoji} [${label(g)}](${g.url})`).join('\n');
      const embed = new EmbedBuilder()
        .setColor(Colors.Aqua)
        .setTitle(tr('game.title'))
        .setDescription(`${list}\n\n${tr('game.body')}`)
        .setFooter({ text: tr('game.credit') });
      const row = new ActionRowBuilder().addComponents(
        GAMES.map((g) => new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(g.url).setLabel(label(g)).setEmoji(g.emoji)),
      );
      return interaction.reply({ embeds: [embed], components: [row] });
    },
  },
];
