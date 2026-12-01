const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { useMainPlayer } = require('discord-player');
const { forGuild } = require('../i18n');

const VOLUME_STEP = 10;
const MAX_VOLUME = 100; // >100 là khuếch đại -> vỡ tiếng (clipping), nên chặn ở 100

/** Hàng nút điều khiển gắn dưới tin "Đang phát". */
function controlRow(paused = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('music:voldown').setEmoji('🔉').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('music:volup').setEmoji('🔊').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('music:pause')
      .setEmoji(paused ? '▶️' : '⏸️')
      .setStyle(paused ? ButtonStyle.Success : ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('music:skip').setEmoji('⏭️').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('music:stop').setEmoji('⏹️').setStyle(ButtonStyle.Danger),
  );
}

function volumeBar(v) {
  const filled = Math.round(Math.min(v, 100) / 10);
  return `${'▰'.repeat(filled)}${'▱'.repeat(10 - filled)} **${v}%**${v > 100 ? ' ⚠️' : ''}`;
}

/** Xử lý nút music:*. Trả về true nếu đã xử lý. */
async function handleControl(interaction) {
  if (!interaction.isButton() || !interaction.customId.startsWith('music:')) return false;
  const action = interaction.customId.split(':')[1];

  const tr = forGuild(interaction.guild);
  const queue = useMainPlayer().nodes.get(interaction.guildId);
  if (!queue?.currentTrack) {
    await interaction.reply({ content: tr('music.noTrack'), ephemeral: true });
    return true;
  }
  if (interaction.member.voice.channelId !== queue.channel?.id) {
    await interaction.reply({ content: tr('music.sameVoice'), ephemeral: true });
    return true;
  }

  switch (action) {
    case 'voldown':
    case 'volup': {
      const cur = queue.node.volume;
      const next = Math.max(0, Math.min(MAX_VOLUME, cur + (action === 'volup' ? VOLUME_STEP : -VOLUME_STEP)));
      queue.node.setVolume(next);
      await interaction.reply({ content: tr('music.volume', { icon: next > cur ? '🔊' : '🔉', bar: volumeBar(next) }), ephemeral: true });
      break;
    }
    case 'pause': {
      const paused = !queue.node.isPaused();
      queue.node.setPaused(paused);
      await interaction.update({ components: [controlRow(paused)] });
      break;
    }
    case 'skip': {
      const title = queue.currentTrack.title;
      queue.node.skip();
      await interaction.update({ components: [] });
      await interaction.followUp(tr('music.btnSkipped', { user: interaction.user, title }));
      break;
    }
    case 'stop':
      queue.delete();
      await interaction.update({ components: [] });
      await interaction.followUp(tr('music.btnStopped', { user: interaction.user }));
      break;
    default:
      return false;
  }
  return true;
}

module.exports = { controlRow, handleControl, volumeBar, MAX_VOLUME };
