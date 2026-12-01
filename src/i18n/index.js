/**
 * Đa ngôn ngữ: chỉ Tiếng Việt (vi) và English (en).
 * - Tin nhắn bot gửi trên Discord: theo ngôn ngữ của server (/setup language, lưu trong data/guilds.json).
 * - Mô tả slash command: Discord tự chọn theo ngôn ngữ app của người dùng (base = English, có bản 'vi').
 * - File log trên máy: luôn tiếng Việt (không qua module này).
 */
const guildConfig = require('../guildConfig');

const dicts = { vi: require('./vi'), en: require('./en') };
const LANGUAGES = Object.keys(dicts);
const DEFAULT_LANGUAGE = 'vi';

function t(lang, key, params = {}) {
  const v = dicts[lang]?.[key] ?? dicts[DEFAULT_LANGUAGE][key];
  if (v === undefined) return key; // thiếu key -> hiện key để dễ phát hiện
  return typeof v === 'function' ? v(params) : v;
}

/** Ngôn ngữ của server (nhận Guild, guildId hoặc null). */
function langOf(guild) {
  const id = typeof guild === 'string' ? guild : guild?.id;
  const lang = id ? guildConfig.get(id).language : DEFAULT_LANGUAGE;
  return LANGUAGES.includes(lang) ? lang : DEFAULT_LANGUAGE;
}

/** Hàm dịch gắn sẵn ngôn ngữ của server: const tr = forGuild(guild); tr('music.paused') */
function forGuild(guild) {
  const lang = langOf(guild);
  const tr = (key, params) => t(lang, key, params);
  tr.lang = lang;
  return tr;
}

function formatDuration(lang, minutes) {
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  const m = minutes % 60;
  const parts = [d && t(lang, 'duration.day', d), h && t(lang, 'duration.hour', h), m && t(lang, 'duration.minute', m)];
  return parts.filter(Boolean).join(' ') || t(lang, 'duration.minute', 0);
}

// ----- Slash command: mô tả 2 ngôn ngữ -----
const localizations = (key) => ({ vi: dicts.vi[key] });

/** Đặt mô tả (English) + bản tiếng Việt cho command / subcommand / option. */
function describe(builder, key) {
  return builder.setDescription(dicts.en[key]).setDescriptionLocalizations(localizations(key));
}

/** Choice cho option, có tên 2 ngôn ngữ. */
function choice(key, value) {
  return { name: dicts.en[key], name_localizations: localizations(key), value };
}

// Kiểm tra 2 file ngôn ngữ có đủ key giống nhau (chạy 1 lần khi khởi động)
for (const [a, b] of [['vi', 'en'], ['en', 'vi']]) {
  const missing = Object.keys(dicts[a]).filter((k) => !(k in dicts[b]));
  if (missing.length) console.warn(`[i18n] ${b}.js thiếu ${missing.length} key: ${missing.join(', ')}`);
}

module.exports = { t, langOf, forGuild, formatDuration, describe, choice, LANGUAGES, DEFAULT_LANGUAGE };
