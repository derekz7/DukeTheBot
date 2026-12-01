const { PermissionFlagsBits } = require('discord.js');
const guildConfig = require('./guildConfig');

/** Người có quyền xử lý (role admin của server hoặc quyền Moderate Members). */
function isStaff(member) {
  if (!member) return false;
  const { adminRoleId } = guildConfig.get(member.guild.id);
  if (adminRoleId && member.roles?.cache?.has(adminRoleId)) return true;
  return member.permissions?.has(PermissionFlagsBits.ModerateMembers) ?? false;
}

/** Gửi log vào kênh log của server (nếu có cấu hình). */
async function sendLog(guild, payload) {
  const { logChannelId } = guildConfig.get(guild.id);
  if (!logChannelId) return;
  try {
    const ch = await guild.channels.fetch(logChannelId);
    if (ch?.isTextBased()) await ch.send(payload);
  } catch (e) {
    require('./logger').warn(guild, 'log', 'Không gửi được vào kênh log:', e.message);
  }
}

/** Cắt ngắn text cho field của embed. `empty` = chuỗi hiển thị khi không có nội dung (đã dịch). */
function truncate(text, empty, max = 1000) {
  if (!text) return empty;
  return text.length > max ? `${text.slice(0, max - 3)}...` : text;
}

module.exports = { isStaff, sendLog, truncate };
