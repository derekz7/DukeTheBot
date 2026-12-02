const { Colors, EmbedBuilder } = require('discord.js');
const { Player, Playlist, QueryType, SearchResult, StreamType, Track, Util } = require('discord-player');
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
    await fillYoutubeInfo(player, track);
    // Gỡ nút khỏi tin "Đang phát" cũ để chỉ còn 1 bảng điều khiển
    const old = queue.metadata?.nowPlayingMessage;
    if (old) old.edit({ components: [] }).catch(() => {});
    const msg = await queue.metadata?.channel
      ?.send({
        embeds: [await nowPlayingEmbed(queue, track)],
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

// YouTube đôi khi trả kết quả tìm kiếm dạng LockupView; discord-player-youtubei khi đó bỏ trống author + duration
// (duration rỗng -> durationMS = NaN, thanh tiến trình /nowplaying hỏng). Hỏi lại YouTube theo ID video để điền.
async function fillYoutubeInfo(player, track) {
  if (track.source !== 'youtube' || (track.author && track.duration)) return;
  try {
    const id = new URL(track.url).searchParams.get('v');
    const tube = player.extractors.get(YT_EXT_ID)?.innertube;
    if (!id || !tube) return;
    const { basic_info: info } = await tube.getBasicInfo(id);
    if (!track.author && info.author) track.author = info.author;
    if (!track.duration && info.duration) track.duration = Util.buildTimeCode(Util.parseMS(info.duration * 1000));
  } catch (e) {
    logger.warn(null, 'music', `Không lấy được tác giả/thời lượng cho ${track.url}: ${e.message}`);
  }
}

const isHttp = (url) => typeof url === 'string' && /^https?:\/\//i.test(url);

/** Extractor Spotify chỉ trả ảnh mặc định (twitter_card-default) -> lấy ảnh album thật qua oEmbed. */
async function spotifyCover(url) {
  try {
    const res = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(3000) });
    return res.ok ? (await res.json()).thumbnail_url ?? null : null;
  } catch {
    return null;
  }
}

/** Ảnh bìa của bài (thumbnail YouTube/Spotify/SoundCloud); không có thì dùng avatar bot. */
async function coverImage(track, client) {
  let url = track.thumbnail;
  if (track.source === 'spotify' && isHttp(track.url) && (!isHttp(url) || url.includes('twitter_card-default'))) {
    url = (await spotifyCover(track.url)) ?? null;
  }
  if (!isHttp(url)) return client.user.displayAvatarURL({ size: 512 });
  // SoundCloud trả ảnh 100x100 (đuôi -large) -> đổi sang bản 500x500 cho rõ
  return url.replace(/-large(\.\w+)$/, '-t500x500$1');
}

/** Embed "Đang phát" kèm ảnh bìa. */
async function nowPlayingEmbed(queue, track) {
  const tr = forGuild(queue.guild);
  return new EmbedBuilder()
    .setColor(Colors.Green)
    .setAuthor({ name: tr('music.nowPlayingHeader') })
    .setTitle(track.title.slice(0, 256))
    .setURL(isHttp(track.url) ? track.url : null)
    .setImage(await coverImage(track, queue.player.client))
    .addFields(
      { name: tr('music.author'), value: track.author || '?', inline: true },
      { name: tr('music.duration'), value: track.duration ? `\`${track.duration}\`` : '?', inline: true },
      { name: tr('music.volumeLabel'), value: `${queue.node.volume}%`, inline: true },
      { name: tr('music.requestedBy'), value: track.requestedBy ? `${track.requestedBy}` : '?', inline: true },
    );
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

const YT_EXT_ID = 'com.retrouser955.discord-player.discord-player-youtubei';

// Link playlist YouTube mà discord-player-youtubei trả 0 bài:
// - youtube.com/playlist?list=... (và music./m.youtube.com): bị regex của thư viện từ chối -> gọi thẳng handle() của extractor.
// - Mix/Radio (watch?v=X&list=RD...): thư viện bỏ qua mọi bài trong Mix (dạng PlaylistPanelVideo) -> tự lấy danh sách Mix.
// Không được thì phát riêng video trong link.
async function youtubeList(player, query, requestedBy) {
  let id, list;
  try {
    const url = new URL(query);
    if (!/(^|\.)youtube\.com$/i.test(url.hostname)) return null;
    id = url.searchParams.get('v');
    list = url.searchParams.get('list');
  } catch {
    return null;
  }
  if (!list) return null;
  const ext = player.extractors.get(YT_EXT_ID);
  if (!ext) return null;

  if (!list.startsWith('RD')) {
    try {
      const res = await ext.handle(`https://www.youtube.com/playlist?list=${list}`, { type: QueryType.YOUTUBE_PLAYLIST, requestedBy });
      if (res.tracks.length) {
        return new SearchResult(player, { query, queryType: QueryType.YOUTUBE_PLAYLIST, playlist: res.playlist, tracks: res.tracks, extractor: ext, requestedBy });
      }
    } catch (e) {
      logger.warn(null, 'music', `Không lấy được playlist ${list}: ${e.message}`);
    }
  }
  if (!id) return null;

  try {
    const { YTNodes } = require('youtubei.js'); // phụ thuộc của discord-player-youtubei
    const info = await ext.innertube.getInfo(new YTNodes.NavigationEndpoint({ watchEndpoint: { videoId: id, playlistId: list } }));
    const vids = (info.playlist?.contents ?? []).filter((n) => n.is(YTNodes.PlaylistPanelVideo));
    if (vids.length) {
      const playlist = new Playlist(player, {
        title: info.playlist.title ?? 'YouTube Mix',
        thumbnail: vids[0].thumbnail?.[0]?.url,
        description: '',
        author: { name: info.playlist.author?.toString() ?? 'YouTube', url: '' },
        tracks: [],
        id: list,
        url: query,
        type: 'playlist',
        source: 'youtube',
      });
      playlist.tracks = vids.map(
        (v) =>
          new Track(player, {
            title: v.title.toString(),
            url: `https://www.youtube.com/watch?v=${v.video_id}`,
            duration: Util.buildTimeCode(Util.parseMS((v.duration?.seconds ?? 0) * 1000)),
            thumbnail: v.thumbnail?.[0]?.url,
            author: v.author,
            requestedBy,
            source: 'youtube',
            queryType: QueryType.YOUTUBE_VIDEO,
            playlist,
          }),
      );
      return new SearchResult(player, { query, queryType: QueryType.YOUTUBE_PLAYLIST, playlist, tracks: playlist.tracks, extractor: ext, requestedBy });
    }
  } catch (e) {
    logger.warn(null, 'music', `Không lấy được Mix ${list}: ${e.message}`);
  }

  const alt = await player.search(`https://www.youtube.com/watch?v=${id}`, { requestedBy }).catch(() => null);
  if (!alt?.hasTracks()) return null;
  return alt;
}

/** Tìm bài: theo thứ tự ưu tiên (YouTube trước), rỗng thì thử Spotify rồi SoundCloud. */
async function searchTracks(player, query, requestedBy) {
  let result = await player.search(query, { requestedBy });
  if (result.hasTracks()) return result;
  if (/^https?:\/\//i.test(query)) return (await youtubeList(player, query, requestedBy)) ?? result; // link thì không đổi nguồn
  for (const id of SEARCH_FALLBACK) {
    if (!player.extractors.get(id)) continue;
    const alt = await player.search(query, { requestedBy, searchEngine: `ext:${id}` }).catch(() => null);
    if (alt?.hasTracks()) {
      return alt;
    }
  }
  return result;
}

module.exports = { initPlayer, searchTracks, keepOnlyVolume };
