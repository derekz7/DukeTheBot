require('dotenv').config();

const num = (v, d) => (v !== undefined && v !== '' && !Number.isNaN(Number(v)) ? Number(v) : d);
const str = (v) => (v && v.trim() ? v.trim() : null);

module.exports = {
  token: str(process.env.DISCORD_TOKEN),
  clientId: str(process.env.CLIENT_ID),
  guildId: str(process.env.GUILD_ID),

  honeypotChannelId: str(process.env.HONEYPOT_CHANNEL_ID),
  adminRoleId: str(process.env.ADMIN_ROLE_ID),
  ticketCategoryId: str(process.env.TICKET_CATEGORY_ID),
  logChannelId: str(process.env.LOG_CHANNEL_ID),

  // Discord giới hạn timeout tối đa 28 ngày
  timeoutMinutes: Math.min(num(process.env.TIMEOUT_MINUTES, 10080), 40320),
  purgeMinutes: num(process.env.PURGE_MINUTES, 10),

  antispam: {
    enabled: process.env.ANTISPAM_ENABLED !== 'false',
    maxMessages: num(process.env.ANTISPAM_MAX_MESSAGES, 6),
    intervalSeconds: num(process.env.ANTISPAM_INTERVAL_SECONDS, 5),
    duplicateLimit: num(process.env.ANTISPAM_DUPLICATE_LIMIT, 4),
  },

  // Key API HenrikDev cho /valorant (https://docs.henrikdev.xyz)
  valorantApiKey: str(process.env.VALORANT_API_KEY),

  // Days to keep finished giveaways in data/giveaway-history.json
  giveawayHistoryDays: num(process.env.GIVEAWAY_HISTORY_DAYS, 30),

  defaultVolume: Math.min(num(process.env.DEFAULT_VOLUME, 40), 100),

  // Ngôn ngữ mặc định cho server chưa chọn (/setup language): 'vi' hoặc 'en'
  defaultLanguage: process.env.DEFAULT_LANGUAGE === 'en' ? 'en' : 'vi',
};
