const { ActivityType, Client, Collection, Events, GatewayIntentBits, Partials } = require('discord.js');
const config = require('./config');
const commands = require('./commands');
const { initPlayer } = require('./music/player');
const antispam = require('./moderation/antispam');
const tickets = require('./moderation/tickets');
const musicControls = require('./music/controls');
const giveaway = require('./commands/giveaway');
const members = require('./commands/members');
const removebg = require('./commands/removebg');
const { ensurePanels } = require('./moderation/panel');
const logger = require('./logger');
const { forGuild } = require('./i18n');

if (!config.token) {
  console.error('Thiếu DISCORD_TOKEN trong .env');
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent, // privileged: bật trong Developer Portal
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.DirectMessages, // nhận tương tác nút trong DM
  ],
  partials: [Partials.Channel],
  // Trạng thái hiển thị dưới tên bot; đặt ở đây để tự gửi lại mỗi lần bot kết nối lại
  presence: { activities: [{ name: '/help', state: '/help', type: ActivityType.Custom }] },
});

client.commands = new Collection(commands.map((c) => [c.data.name, c]));

client.once(Events.ClientReady, async (c) => {
  await initPlayer(c);
  logger.info(null, 'bot', `✅ Đã đăng nhập: ${c.user.tag} — ${c.guilds.cache.size} server`);
  await ensurePanels(c);
  giveaway.resume(c);
});

client.on(Events.GuildCreate, (g) => logger.info(g, 'bot', `Bot được thêm vào server (${g.memberCount} thành viên)`));
client.on(Events.GuildDelete, (g) => logger.info(g, 'bot', 'Bot bị xoá khỏi server'));

client.on(Events.MessageCreate, (message) => {
  antispam.handleMessage(message).catch((e) => logger.error(message.guild, 'antispam', e));
});

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (interaction.isAutocomplete()) {
      await client.commands.get(interaction.commandName)?.autocomplete?.(interaction);
      return;
    }
    if (interaction.isChatInputCommand() || interaction.isMessageContextMenuCommand()) {
      const cmd = client.commands.get(interaction.commandName);
      // Chỉ ghi lệnh quản trị (có giới hạn quyền: /timeout, /clear, /setup...); lệnh nhạc/tra cứu không cần
      if (cmd?.data.default_member_permissions) {
        logger.info(interaction.guild, 'command', `${interaction.user.tag} (${interaction.user.id}) dùng ${interaction.toString()}`);
      }
      if (cmd) await cmd.execute(interaction);
      return;
    }
    if ((interaction.isButton() || interaction.isStringSelectMenu()) && interaction.customId.startsWith('music:')) {
      await musicControls.handleControl(interaction);
      return;
    }
    if (interaction.isButton() && interaction.customId.startsWith('members:copy:')) {
      await members.handleCopy(interaction);
      return;
    }
    if (interaction.isButton() && interaction.customId === 'giveaway:join') {
      await giveaway.handleJoin(interaction);
      return;
    }
    if ((interaction.isButton() || interaction.isModalSubmit()) && interaction.customId.startsWith('removebg:')) {
      await removebg.handleComponent(interaction);
      return;
    }
    if (interaction.isButton() || interaction.isModalSubmit()) {
      await tickets.handleComponent(interaction);
    }
  } catch (e) {
    logger.error(interaction.guild, 'interaction', `${interaction.customId ?? interaction.commandName ?? '?'} từ ${interaction.user.tag}:`, e);
    const payload = { content: forGuild(interaction.guild)('common.error'), ephemeral: true };
    if (interaction.isRepliable()) {
      if (interaction.deferred || interaction.replied) await interaction.followUp(payload).catch(() => {});
      else await interaction.reply(payload).catch(() => {});
    }
  }
});

process.on('unhandledRejection', (e) => logger.error(null, 'unhandledRejection', e));
// Tránh để lỗi lẻ (vd: lỗi voice) làm sập cả bot -> vẫn giữ anti-spam/ticket hoạt động
process.on('uncaughtException', (e) => logger.error(null, 'uncaughtException', e));

client.login(config.token);
