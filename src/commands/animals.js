const { EmbedBuilder, SlashCommandBuilder } = require('discord.js');
const { forGuild, describe } = require('../i18n');
const logger = require('../logger');

// TheCatAPI and TheDogAPI share one API shape; both public endpoints need no key.
const animal = (name, url, source) => ({
  data: describe(new SlashCommandBuilder().setName(name), `cmd.${name}`),
  async execute(interaction) {
    const tr = forGuild(interaction.guild);
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const [pic] = await res.json();
      if (!pic?.url) throw new Error('empty response');
      const embed = new EmbedBuilder().setTitle(tr(`${name}.title`)).setImage(pic.url).setFooter({ text: source });
      return interaction.reply({ embeds: [embed] });
    } catch (e) {
      logger.warn(interaction.guild, name, e.message);
      return interaction.reply({ content: tr(`${name}.failed`), ephemeral: true });
    }
  },
});

module.exports = [
  animal('cat', 'https://api.thecatapi.com/v1/images/search', 'TheCatAPI'),
  animal('dog', 'https://api.thedogapi.com/v1/images/search', 'TheDogAPI'),
];
