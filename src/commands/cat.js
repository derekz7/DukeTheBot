const { EmbedBuilder, SlashCommandBuilder } = require('discord.js');
const { forGuild, describe } = require('../i18n');
const logger = require('../logger');

module.exports = [
  {
    data: describe(new SlashCommandBuilder().setName('cat'), 'cmd.cat'),
    async execute(interaction) {
      const tr = forGuild(interaction.guild);
      try {
        // Public endpoint, no API key needed.
        const res = await fetch('https://api.thecatapi.com/v1/images/search', { signal: AbortSignal.timeout(10_000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const [cat] = await res.json();
        if (!cat?.url) throw new Error('empty response');
        const embed = new EmbedBuilder().setTitle(tr('cat.title')).setImage(cat.url).setFooter({ text: 'TheCatAPI' });
        return interaction.reply({ embeds: [embed] });
      } catch (e) {
        logger.warn(interaction.guild, 'cat', e.message);
        return interaction.reply({ content: tr('cat.failed'), ephemeral: true });
      }
    },
  },
];
