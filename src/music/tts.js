// Đọc chữ thành giọng nói (/speak) bằng Microsoft Edge TTS.
// Chạy riêng với discord-player: mỗi server một kết nối voice + AudioPlayer riêng, câu nói xếp hàng đọc lần lượt.
const { Readable } = require('node:stream');
const { joinVoiceChannel, createAudioPlayer, createAudioResource, AudioPlayerStatus } = require('discord-voip');
const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');
const logger = require('../logger');

const VOICES = {
  vi: { male: 'vi-VN-NamMinhNeural', female: 'vi-VN-HoaiMyNeural' },
  en: { male: 'en-US-GuyNeural', female: 'en-US-JennyNeural' },
};
const IDLE_LEAVE_MS = 5 * 60_000;

/** guildId -> { channelId, connection, audioPlayer, queue: Buffer[], idleTimer } */
const sessions = new Map();

const escapeXml = (s) => s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);

async function synthOnce(voice, text) {
  const tts = new MsEdgeTTS();
  try {
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(escapeXml(text));
    const chunks = [];
    for await (const c of audioStream) chunks.push(c);
    return Buffer.concat(chunks);
  } finally {
    tts.close();
  }
}

/** Tạo mp3 cho câu nói; dịch vụ Edge ngắt giữa chừng ~20% số lần nên thử tối đa 3 lần. */
async function synthesize(lang, gender, text) {
  const voice = (VOICES[lang] ?? VOICES.en)[gender];
  for (let attempt = 1; ; attempt++) {
    try {
      return await synthOnce(voice, text);
    } catch (e) {
      if (attempt >= 3) throw e;
      logger.warn(null, 'tts', `Edge TTS lỗi (lần ${attempt}), thử lại: ${e.message}`);
    }
  }
}

/** Kênh voice mà /speak đang dùng ở server này (null nếu không có). */
function channelOf(guildId) {
  return sessions.get(guildId)?.channelId ?? null;
}

/** Dừng đọc, bỏ hàng chờ, rời kênh. Trả về true nếu trước đó có phiên đang chạy. */
function stop(guildId) {
  const s = sessions.get(guildId);
  if (!s) return false;
  sessions.delete(guildId);
  clearTimeout(s.idleTimer);
  s.queue.length = 0;
  s.audioPlayer.stop(true);
  s.connection.destroy();
  return true;
}

function playNext(guildId) {
  const s = sessions.get(guildId);
  if (!s) return;
  const buf = s.queue.shift();
  if (!buf) {
    s.idleTimer = setTimeout(() => stop(guildId), IDLE_LEAVE_MS);
    return;
  }
  clearTimeout(s.idleTimer);
  s.audioPlayer.play(createAudioResource(Readable.from(buf)));
}

function getSession(voiceChannel) {
  const guildId = voiceChannel.guild.id;
  let s = sessions.get(guildId);
  if (s) return s;
  const connection = joinVoiceChannel({
    channelId: voiceChannel.id,
    guildId,
    adapterCreator: voiceChannel.guild.voiceAdapterCreator,
    selfDeaf: true,
  });
  const audioPlayer = createAudioPlayer();
  connection.subscribe(audioPlayer);
  s = { channelId: voiceChannel.id, connection, audioPlayer, queue: [], idleTimer: null };
  sessions.set(guildId, s);
  audioPlayer.on(AudioPlayerStatus.Idle, () => playNext(guildId));
  audioPlayer.on('error', (e) => logger.error(voiceChannel.guild, 'tts', 'AudioPlayer lỗi:', e));
  connection.on('stateChange', (_, next) => {
    if (next.status === 'destroyed' || next.status === 'disconnected') {
      if (sessions.get(guildId) === s) stop(guildId);
    }
  });
  return s;
}

/** Xếp mp3 (từ synthesize) vào hàng đọc của server; vào kênh nếu chưa ở trong. */
function enqueue(voiceChannel, buf) {
  const s = getSession(voiceChannel);
  s.queue.push(buf);
  if (s.audioPlayer.state.status === AudioPlayerStatus.Idle) playNext(voiceChannel.guild.id);
}

module.exports = { synthesize, enqueue, stop, channelOf };
