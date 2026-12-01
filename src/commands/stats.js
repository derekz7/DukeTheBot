const { Colors, EmbedBuilder, SlashCommandBuilder, version: djsVersion } = require('discord.js');
const { useMainPlayer } = require('discord-player');
const { forGuild, describe, formatDuration } = require('../i18n');

const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

module.exports = [
  {
    data: describe(new SlashCommandBuilder().setName('stats'), 'cmd.stats'),
    async execute(interaction) {
      const tr = forGuild(interaction.guild);
      const client = interaction.client;

      // Phiên nhạc: số server bot đang ở trong voice / số server đang phát thật
      const queues = [...useMainPlayer().nodes.cache.values()];
      const playing = queues.filter((q) => q.isPlaying() && !q.node.isPaused()).length;

      const mem = process.memoryUsage();
      const ping = client.ws.ping;

      const embed = new EmbedBuilder()
        .setColor(Colors.Blurple)
        .setTitle(tr('stats.title', { name: client.user.username }))
        .setThumbnail(client.user.displayAvatarURL())
        .addFields(
          { name: tr('stats.uptime'), value: formatDuration(tr.lang, Math.floor(process.uptime() / 60)), inline: true },
          { name: tr('stats.ping'), value: ping >= 0 ? `${ping} ms` : '—', inline: true },
          { name: tr('stats.servers'), value: String(client.guilds.cache.size), inline: true },
          { name: tr('stats.memory'), value: tr('stats.memoryValue', { rss: mb(mem.rss), heap: mb(mem.heapUsed) }), inline: true },
          { name: tr('stats.music'), value: tr('stats.musicValue', { active: queues.length, playing }), inline: true },
          { name: tr('stats.versions'), value: `Node ${process.version} · discord.js v${djsVersion}`, inline: true },
        )
        .setTimestamp();

      return interaction.reply({ embeds: [embed] });
    },
  },
];
