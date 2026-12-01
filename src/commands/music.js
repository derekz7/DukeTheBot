const { SlashCommandBuilder, EmbedBuilder, Colors } = require('discord.js');
const { useMainPlayer, QueueRepeatMode } = require('discord-player');
const config = require('../config');
const { volumeBar, MAX_VOLUME } = require('../music/controls');

const getQueue = (interaction) => useMainPlayer().nodes.get(interaction.guildId);

/** Kiểm tra user đang ở cùng voice với bot và có hàng chờ. */
function requireQueue(interaction) {
  const queue = getQueue(interaction);
  if (!queue || !queue.currentTrack) {
    interaction.reply({ content: '❌ Hiện không có bài nào đang phát.', ephemeral: true });
    return null;
  }
  const vc = interaction.member.voice.channel;
  if (!vc || vc.id !== queue.channel?.id) {
    interaction.reply({ content: '❌ Bạn phải ở cùng kênh voice với bot.', ephemeral: true });
    return null;
  }
  return queue;
}

module.exports = [
  {
    data: new SlashCommandBuilder()
      .setName('play')
      .setDescription('Phát nhạc từ tên bài hoặc link (YouTube, SoundCloud, Spotify...)')
      .addStringOption((o) => o.setName('query').setDescription('Tên bài hoặc link').setRequired(true)),
    async execute(interaction) {
      const vc = interaction.member.voice.channel;
      if (!vc) return interaction.reply({ content: '❌ Bạn cần vào một kênh voice trước.', ephemeral: true });

      const me = interaction.guild.members.me;
      if (me.voice.channelId && me.voice.channelId !== vc.id) {
        return interaction.reply({ content: '❌ Bot đang phát ở kênh voice khác.', ephemeral: true });
      }

      await interaction.deferReply();
      const query = interaction.options.getString('query', true);
      try {
        const { track, searchResult } = await useMainPlayer().play(vc, query, {
          requestedBy: interaction.user,
          nodeOptions: {
            metadata: { channel: interaction.channel },
            volume: config.defaultVolume,
            leaveOnEmpty: true,
            leaveOnEmptyCooldown: 60_000,
            leaveOnEnd: true,
            leaveOnEndCooldown: 120_000,
            selfDeaf: true,
            // Tắt các bộ xử lý DSP không dùng tới (chạy bằng JS, tốn CPU -> dễ rè/giật)
            disableEqualizer: true,
            disableBiquad: true,
            disableFilterer: true,
            disableResampler: true,
            // Đệm nhiều hơn để mạng chập chờn không gây đứt tiếng
            bufferingTimeout: 5000,
          },
        });
        const msg = searchResult.hasPlaylist()
          ? `📃 Đã thêm playlist **${searchResult.playlist.title}** (${searchResult.tracks.length} bài)`
          : `🔎 Đã tìm thấy: **${track.title}**`;
        return interaction.editReply(msg);
      } catch (e) {
        require('../logger').error(interaction.guild, 'play', `"${query}" từ ${interaction.user.tag} lỗi:`, e);
        return interaction.editReply(`❌ Không phát được: ${e.message}`);
      }
    },
  },
  {
    data: new SlashCommandBuilder().setName('skip').setDescription('Bỏ qua bài hiện tại'),
    async execute(interaction) {
      const queue = requireQueue(interaction);
      if (!queue) return;
      const title = queue.currentTrack.title;
      queue.node.skip();
      return interaction.reply(`⏭️ Đã bỏ qua **${title}**`);
    },
  },
  {
    data: new SlashCommandBuilder().setName('stop').setDescription('Dừng phát và rời kênh voice'),
    async execute(interaction) {
      const queue = requireQueue(interaction);
      if (!queue) return;
      queue.delete();
      return interaction.reply('⏹️ Đã dừng phát nhạc.');
    },
  },
  {
    data: new SlashCommandBuilder().setName('pause').setDescription('Tạm dừng'),
    async execute(interaction) {
      const queue = requireQueue(interaction);
      if (!queue) return;
      queue.node.setPaused(true);
      return interaction.reply('⏸️ Đã tạm dừng.');
    },
  },
  {
    data: new SlashCommandBuilder().setName('resume').setDescription('Tiếp tục phát'),
    async execute(interaction) {
      const queue = requireQueue(interaction);
      if (!queue) return;
      queue.node.setPaused(false);
      return interaction.reply('▶️ Tiếp tục phát.');
    },
  },
  {
    data: new SlashCommandBuilder().setName('queue').setDescription('Xem hàng chờ'),
    async execute(interaction) {
      const queue = getQueue(interaction);
      if (!queue?.currentTrack) return interaction.reply({ content: 'Hàng chờ trống.', ephemeral: true });
      const tracks = queue.tracks.toArray();
      const lines = tracks.slice(0, 10).map((t, i) => `**${i + 1}.** ${t.title} — \`${t.duration}\``);
      if (tracks.length > 10) lines.push(`...và ${tracks.length - 10} bài nữa`);
      const embed = new EmbedBuilder()
        .setColor(Colors.Blurple)
        .setTitle('🎵 Hàng chờ')
        .setDescription(`**Đang phát:** ${queue.currentTrack.title}\n\n${lines.join('\n') || '*Không có bài tiếp theo*'}`);
      return interaction.reply({ embeds: [embed] });
    },
  },
  {
    data: new SlashCommandBuilder().setName('nowplaying').setDescription('Bài đang phát'),
    async execute(interaction) {
      const queue = getQueue(interaction);
      const track = queue?.currentTrack;
      if (!track) return interaction.reply({ content: 'Không có bài nào đang phát.', ephemeral: true });
      const embed = new EmbedBuilder()
        .setColor(Colors.Green)
        .setTitle(track.title)
        .setURL(track.url)
        .setThumbnail(track.thumbnail)
        .setDescription(queue.node.createProgressBar() ?? '')
        .addFields(
          { name: 'Tác giả', value: track.author || '?', inline: true },
          { name: 'Yêu cầu bởi', value: track.requestedBy ? `${track.requestedBy}` : '?', inline: true },
        );
      return interaction.reply({ embeds: [embed] });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('volume')
      .setDescription('Xem hoặc chỉnh âm lượng')
      .addIntegerOption((o) =>
        o
          .setName('value')
          .setDescription(`0-${MAX_VOLUME} (bỏ trống để xem âm lượng hiện tại)`)
          .setMinValue(0)
          .setMaxValue(MAX_VOLUME),
      ),
    async execute(interaction) {
      const queue = requireQueue(interaction);
      if (!queue) return;
      const v = interaction.options.getInteger('value');
      if (v === null) return interaction.reply({ content: `🔊 Âm lượng hiện tại: ${volumeBar(queue.node.volume)}`, ephemeral: true });
      queue.node.setVolume(v);
      return interaction.reply(`🔊 ${interaction.user} chỉnh âm lượng: ${volumeBar(v)}`);
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('loop')
      .setDescription('Chế độ lặp')
      .addStringOption((o) =>
        o
          .setName('mode')
          .setDescription('Kiểu lặp')
          .setRequired(true)
          .addChoices(
            { name: 'Tắt', value: 'off' },
            { name: 'Bài hiện tại', value: 'track' },
            { name: 'Cả hàng chờ', value: 'queue' },
            { name: 'Autoplay (tự thêm bài liên quan)', value: 'autoplay' },
          ),
      ),
    async execute(interaction) {
      const queue = requireQueue(interaction);
      if (!queue) return;
      const mode = interaction.options.getString('mode', true);
      const map = {
        off: QueueRepeatMode.OFF,
        track: QueueRepeatMode.TRACK,
        queue: QueueRepeatMode.QUEUE,
        autoplay: QueueRepeatMode.AUTOPLAY,
      };
      queue.setRepeatMode(map[mode]);
      return interaction.reply(`🔁 Chế độ lặp: **${mode}**`);
    },
  },
  {
    data: new SlashCommandBuilder().setName('shuffle').setDescription('Xáo trộn hàng chờ'),
    async execute(interaction) {
      const queue = requireQueue(interaction);
      if (!queue) return;
      queue.tracks.shuffle();
      return interaction.reply('🔀 Đã xáo trộn hàng chờ.');
    },
  },
];
