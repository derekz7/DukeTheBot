const { REST, Routes } = require('discord.js');
const config = require('./config');
const commands = require('./commands');

/**
 * npm run deploy            -> đăng ký GLOBAL (dùng được ở mọi server có bot)
 *                              + xoá lệnh riêng của GUILD_ID (nếu có) để không bị hiện trùng
 * npm run deploy -- --guild -> chỉ đăng ký cho GUILD_ID (cập nhật ngay, dùng khi đang phát triển)
 */
if (!config.token || !config.clientId) {
  console.error('Thiếu DISCORD_TOKEN hoặc CLIENT_ID trong .env');
  process.exit(1);
}

const body = commands.map((c) => c.data.toJSON());
const rest = new REST().setToken(config.token);
const guildOnly = process.argv.includes('--guild');

(async () => {
  if (guildOnly) {
    if (!config.guildId) throw new Error('Cần GUILD_ID trong .env để dùng --guild');
    const data = await rest.put(Routes.applicationGuildCommands(config.clientId, config.guildId), { body });
    console.log(`✅ Đã đăng ký ${data.length} lệnh cho server ${config.guildId} (chỉ server này)`);
    return;
  }

  const data = await rest.put(Routes.applicationCommands(config.clientId), { body });
  console.log(`✅ Đã đăng ký ${data.length} lệnh GLOBAL (mọi server có bot)`);

  if (config.guildId) {
    await rest.put(Routes.applicationGuildCommands(config.clientId, config.guildId), { body: [] });
    console.log(`🧹 Đã xoá lệnh riêng của server ${config.guildId} để tránh hiện trùng`);
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
