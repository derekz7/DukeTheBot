const { Player, StreamType } = require('discord-player');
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
    const ext = await player.extractors.register(yt.YoutubeExtractor ?? yt.YoutubeiExtractor, {});
    if (ext) ext.priority = 3;
  } catch (e) {
    logger.warn(null, 'music', 'Không load được YouTube extractor:', e.message);
  }

  // Thứ tự ưu tiên khi tìm bằng chữ và khi lấy luồng dự phòng (bài phát lỗi -> thử nguồn kế tiếp):
  // YouTube (3) -> Spotify (2, tự chuyển sang YouTube/SoundCloud để phát) -> SoundCloud và các nguồn khác (1).
  // Mặc định mọi nguồn cùng priority 1 nên SoundCloud (nạp trước) luôn thắng -> hay ra bản reupload/slowed.
  const spotify = player.extractors.get('com.discord-player.spotifyextractor');
  if (spotify) spotify.priority = 2;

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

// Chuỗi xử lý âm thanh (DSP) của discord-player: muốn chỉnh được âm lượng thì phải bật chuỗi này
// (disableFilterer: true tắt luôn bộ volume -> volume luôn báo 100, setVolume không có tác dụng).
// Nhưng khi bật, thư viện tự tạo thêm reverb/compressor/biquad/resampler/seeker (các option disableX bị bỏ qua
// nếu không truyền preset) và reverb mặc định làm đổi tiếng. Hook này tắt hết, chỉ giữ volume -> tiếng y như gốc.
const UNUSED_DSP = ['resampler', 'equalizer', 'filters', 'biquad', 'compressor', 'reverb', 'seeker'];
async function keepOnlyVolume(stream, queue) {
  const dsp = queue.dispatcher?.dsp;
  for (const k of UNUSED_DSP) if (dsp?.[k]) dsp[k].disabled = true;
  return { stream, type: StreamType.Raw };
}

// Nguồn thử lần lượt khi tìm bằng chữ mà nguồn ưu tiên (YouTube) không ra bài nào.
// discord-player chỉ hỏi 1 nguồn cho mỗi lượt tìm, không tự chuyển nguồn khi kết quả rỗng.
const SEARCH_FALLBACK = ['com.discord-player.spotifyextractor', 'com.discord-player.soundcloudextractor'];

/** Tìm bài: theo thứ tự ưu tiên (YouTube trước), rỗng thì thử Spotify rồi SoundCloud. */
async function searchTracks(player, query, requestedBy) {
  let result = await player.search(query, { requestedBy });
  if (result.hasTracks() || /^https?:\/\//i.test(query)) return result; // link thì không đổi nguồn
  for (const id of SEARCH_FALLBACK) {
    if (!player.extractors.get(id)) continue;
    const alt = await player.search(query, { requestedBy, searchEngine: `ext:${id}` }).catch(() => null);
    if (alt?.hasTracks()) {
      logger.info(null, 'music', `Không tìm thấy "${query}" ở nguồn ưu tiên, dùng ${id}`);
      return alt;
    }
  }
  return result;
}

module.exports = { initPlayer, searchTracks, keepOnlyVolume };
