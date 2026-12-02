const { SlashCommandBuilder, EmbedBuilder, Colors } = require('discord.js');
const { useMainPlayer, QueueRepeatMode } = require('discord-player');
const config = require('../config');
const { volumeBar, MAX_VOLUME } = require('../music/controls');
const { forGuild, describe, choice } = require('../i18n');
const logger = require('../logger');
const { searchTracks, keepOnlyVolume } = require('../music/player');
const tts = require('../music/tts');

const getQueue = (interaction) => useMainPlayer().nodes.get(interaction.guildId);

/** Kiểm tra user đang ở cùng voice với bot và có hàng chờ. */
function requireQueue(interaction, tr) {
  const queue = getQueue(interaction);
  if (!queue || !queue.currentTrack) {
    interaction.reply({ content: tr('music.noTrack'), ephemeral: true });
    return null;
  }
  const vc = interaction.member.voice.channel;
  if (!vc || vc.id !== queue.channel?.id) {
    interaction.reply({ content: tr('music.sameVoice'), ephemeral: true });
    return null;
  }
  return queue;
}

const LOOP_MODES = {
  off: QueueRepeatMode.OFF,
  track: QueueRepeatMode.TRACK,
  queue: QueueRepeatMode.QUEUE,
  autoplay: QueueRepeatMode.AUTOPLAY,
};

module.exports = [
  {
    data: describe(new SlashCommandBuilder().setName('play'), 'cmd.play').addStringOption((o) =>
      describe(o.setName('query'), 'cmd.play.query').setRequired(true),
    ),
    async execute(interaction) {
      const tr = forGuild(interaction.guild);
      const vc = interaction.member.voice.channel;
      if (!vc) return interaction.reply({ content: tr('music.joinVoice'), ephemeral: true });

      // Bot đang ở kênh vì /speak -> nhường cho nhạc (dừng đọc, rời kênh)
      const wasSpeaking = tts.stop(interaction.guildId);
      const me = interaction.guild.members.me;
      if (!wasSpeaking && me.voice.channelId && me.voice.channelId !== vc.id) {
        return interaction.reply({ content: tr('music.busyElsewhere'), ephemeral: true });
      }

      await interaction.deferReply();
      const query = interaction.options.getString('query', true);
      try {
        const player = useMainPlayer();
        const found = await searchTracks(player, query, interaction.user);
        if (!found.hasTracks()) return interaction.editReply(tr('music.noResults', { query }));
        const { track, searchResult } = await player.play(vc, found, {
          requestedBy: interaction.user,
          nodeOptions: {
            metadata: { channel: interaction.channel },
            volume: config.defaultVolume,
            leaveOnEmpty: true,
            leaveOnEmptyCooldown: 60_000,
            leaveOnEnd: true,
            leaveOnEndCooldown: 120_000,
            selfDeaf: true,
            // Chỉ giữ bộ chỉnh âm lượng trong chuỗi DSP (xem keepOnlyVolume trong music/player.js)
            disableEqualizer: true,
            onAfterCreateStream: keepOnlyVolume,
            // Đệm nhiều hơn để mạng chập chờn không gây đứt tiếng
            bufferingTimeout: 5000,
          },
        });
        const msg = searchResult.hasPlaylist()
          ? tr('music.playlistAdded', { title: searchResult.playlist.title, count: searchResult.tracks.length })
          : tr('music.found', { title: track.title });
        return interaction.editReply(msg);
      } catch (e) {
        logger.error(interaction.guild, 'play', `"${query}" từ ${interaction.user.tag} lỗi:`, e);
        return interaction.editReply(tr('music.playFailed', { error: e.message }));
      }
    },
  },
  {
    data: describe(new SlashCommandBuilder().setName('skip'), 'cmd.skip'),
    async execute(interaction) {
      const tr = forGuild(interaction.guild);
      const queue = requireQueue(interaction, tr);
      if (!queue) return;
      const title = queue.currentTrack.title;
      queue.node.skip();
      return interaction.reply(tr('music.skipped', { title }));
    },
  },
  {
    data: describe(new SlashCommandBuilder().setName('stop'), 'cmd.stop'),
    async execute(interaction) {
      const tr = forGuild(interaction.guild);
      const queue = requireQueue(interaction, tr);
      if (!queue) return;
      queue.delete();
      return interaction.reply(tr('music.stopped'));
    },
  },
  {
    data: describe(new SlashCommandBuilder().setName('pause'), 'cmd.pause'),
    async execute(interaction) {
      const tr = forGuild(interaction.guild);
      const queue = requireQueue(interaction, tr);
      if (!queue) return;
      queue.node.setPaused(true);
      return interaction.reply(tr('music.paused'));
    },
  },
  {
    data: describe(new SlashCommandBuilder().setName('resume'), 'cmd.resume'),
    async execute(interaction) {
      const tr = forGuild(interaction.guild);
      const queue = requireQueue(interaction, tr);
      if (!queue) return;
      queue.node.setPaused(false);
      return interaction.reply(tr('music.resumed'));
    },
  },
  {
    data: describe(new SlashCommandBuilder().setName('queue'), 'cmd.queue'),
    async execute(interaction) {
      const tr = forGuild(interaction.guild);
      const queue = getQueue(interaction);
      if (!queue?.currentTrack) return interaction.reply({ content: tr('music.queueEmpty'), ephemeral: true });
      const tracks = queue.tracks.toArray();
      const lines = tracks.slice(0, 10).map((t, i) => `**${i + 1}.** ${t.title} — \`${t.duration}\``);
      if (tracks.length > 10) lines.push(tr('music.queueMore', { count: tracks.length - 10 }));
      const embed = new EmbedBuilder()
        .setColor(Colors.Blurple)
        .setTitle(tr('music.queueTitle'))
        .setDescription(`${tr('music.queueNow', { title: queue.currentTrack.title })}\n\n${lines.join('\n') || tr('music.queueNoNext')}`);
      return interaction.reply({ embeds: [embed] });
    },
  },
  {
    data: describe(new SlashCommandBuilder().setName('nowplaying'), 'cmd.nowplaying'),
    async execute(interaction) {
      const tr = forGuild(interaction.guild);
      const queue = getQueue(interaction);
      const track = queue?.currentTrack;
      if (!track) return interaction.reply({ content: tr('music.noTrack'), ephemeral: true });
      const embed = new EmbedBuilder()
        .setColor(Colors.Green)
        .setTitle(track.title)
        .setURL(track.url)
        .setThumbnail(track.thumbnail)
        .setDescription(queue.node.createProgressBar() ?? '')
        .addFields(
          { name: tr('music.author'), value: track.author || '?', inline: true },
          { name: tr('music.requestedBy'), value: track.requestedBy ? `${track.requestedBy}` : '?', inline: true },
        );
      return interaction.reply({ embeds: [embed] });
    },
  },
  {
    data: describe(new SlashCommandBuilder().setName('volume'), 'cmd.volume').addIntegerOption((o) =>
      describe(o.setName('value'), 'cmd.volume.value').setMinValue(0).setMaxValue(MAX_VOLUME),
    ),
    async execute(interaction) {
      const tr = forGuild(interaction.guild);
      const queue = requireQueue(interaction, tr);
      if (!queue) return;
      const v = interaction.options.getInteger('value');
      if (v === null) return interaction.reply({ content: tr('music.volumeCurrent', { bar: volumeBar(queue.node.volume) }), ephemeral: true });
      queue.node.setVolume(v);
      return interaction.reply(tr('music.volumeSet', { user: interaction.user, bar: volumeBar(v) }));
    },
  },
  {
    data: describe(new SlashCommandBuilder().setName('loop'), 'cmd.loop').addStringOption((o) =>
      describe(o.setName('mode'), 'cmd.loop.mode')
        .setRequired(true)
        .addChoices(...Object.keys(LOOP_MODES).map((m) => choice(`loop.${m}`, m))),
    ),
    async execute(interaction) {
      const tr = forGuild(interaction.guild);
      const queue = requireQueue(interaction, tr);
      if (!queue) return;
      const mode = interaction.options.getString('mode', true);
      queue.setRepeatMode(LOOP_MODES[mode]);
      return interaction.reply(tr('music.loopSet', { mode: tr(`loop.${mode}`) }));
    },
  },
  {
    data: describe(new SlashCommandBuilder().setName('shuffle'), 'cmd.shuffle'),
    async execute(interaction) {
      const tr = forGuild(interaction.guild);
      const queue = requireQueue(interaction, tr);
      if (!queue) return;
      queue.tracks.shuffle();
      return interaction.reply(tr('music.shuffled'));
    },
  },
];
