const { Player } = require('discord-player');
const { DefaultExtractors } = require('@discord-player/extractor');
const { controlRow } = require('./controls');
const logger = require('../logger');
const { forGuild } = require('../i18n');

async function initPlayer(client) {
  const player = new Player(client);

  // SoundCloud, Spotify (metadata), Apple Music, file/URL trực tiếp...
  await player.extractors.loadMulti(DefaultExtractors);

  // YouTube
  try {
    const yt = require('discord-player-youtubei');
    // v3 đổi tên YoutubeiExtractor -> YoutubeExtractor
    await player.extractors.register(yt.YoutubeExtractor ?? yt.YoutubeiExtractor, {});
  } catch (e) {
    logger.warn(null, 'music', 'Không load được YouTube extractor:', e.message);
  }

  // Gửi tin vào kênh text đã gọi /play, dịch theo ngôn ngữ server
  const say = (queue, key, params) => queue.metadata?.channel?.send(forGuild(queue.guild)(key, params)).catch(() => {});

  player.events.on('playerStart', async (queue, track) => {
    logger.info(queue.guild, 'music', `Phát: ${track.title} — ${track.author} (${track.url}) | yêu cầu bởi ${track.requestedBy?.tag ?? '?'}`);
    // Gỡ nút khỏi tin "Đang phát" cũ để chỉ còn 1 bảng điều khiển
    const old = queue.metadata?.nowPlayingMessage;
    if (old) old.edit({ components: [] }).catch(() => {});
    const msg = await queue.metadata?.channel
      ?.send({
        content: forGuild(queue.guild)('music.nowPlaying', {
          title: track.title,
          author: track.author,
          duration: track.duration,
          volume: queue.node.volume,
        }),
        components: [controlRow(false)],
      })
      .catch(() => null);
    if (queue.metadata) queue.metadata.nowPlayingMessage = msg;
  });
  const clearControls = (queue) => {
    queue.metadata?.nowPlayingMessage?.edit({ components: [] }).catch(() => {});
  };
  player.events.on('emptyQueue', clearControls);
  player.events.on('queueDelete', clearControls);
  player.events.on('disconnect', clearControls);
  player.events.on('audioTrackAdd', (queue, track) => {
    if (queue.isPlaying()) say(queue, 'music.trackAdded', { title: track.title });
  });
  player.events.on('emptyQueue', (queue) => say(queue, 'music.queueFinished'));
  player.events.on('emptyChannel', (queue) => say(queue, 'music.channelEmpty'));
  player.events.on('playerError', (queue, error) => {
    logger.error(queue.guild, 'music', 'playerError:', error);
    say(queue, 'music.playerError', { error: error.message });
  });
  player.events.on('error', (queue, error) => logger.error(queue.guild, 'music', 'error:', error));

  // Bật DEBUG_MUSIC=true trong .env để xem log chi tiết khi phát nhạc bị lỗi/im lặng
  if (process.env.DEBUG_MUSIC === 'true') {
    player.on('debug', (m) => logger.info(null, 'player:debug', m));
    player.events.on('debug', (queue, m) => logger.info(queue.guild, 'queue:debug', m));
  }

  return player;
}

module.exports = { initPlayer };
