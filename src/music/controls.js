const { ActionRowBuilder, ButtonBuilder, ButtonStyle, Colors, EmbedBuilder, StringSelectMenuBuilder } = require('discord.js');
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

const QUEUE_PAGE_SIZE = 10;

/** Một trang /queue kèm nút ◀ ▶ (customId music:queue:<trang>). */
function queuePage(queue, tr, page = 0) {
  const tracks = queue.tracks.toArray();
  const pages = Math.max(1, Math.ceil(tracks.length / QUEUE_PAGE_SIZE));
  page = Math.min(Math.max(0, page || 0), pages - 1); // hàng chờ có thể đã ngắn lại từ lúc gửi tin
  const start = page * QUEUE_PAGE_SIZE;
  const lines = tracks
    .slice(start, start + QUEUE_PAGE_SIZE)
    .map((t, i) => `**${start + i + 1}.** ${t.title} — \`${t.duration}\``);
  const embed = new EmbedBuilder()
    .setColor(Colors.Blurple)
    .setTitle(tr('music.queueTitle'))
    .setDescription(`${tr('music.queueNow', { title: queue.currentTrack.title })}\n\n${lines.join('\n') || tr('music.queueNoNext')}`);
  if (!tracks.length) return { embeds: [embed], components: [] };
  // Menu chọn bài trong trang này để phát ngay (value = track.id, không dùng vị trí vì hàng chờ có thể đã đổi)
  const jumpRow = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`music:jump:${page}`)
      .setPlaceholder(tr('music.jumpPlaceholder'))
      .addOptions(
        tracks.slice(start, start + QUEUE_PAGE_SIZE).map((t, i) => ({
          label: `${start + i + 1}. ${t.title}`.slice(0, 100),
          value: t.id,
        })),
      ),
  );
  if (pages === 1) return { embeds: [embed], components: [jumpRow] };
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`music:queue:${page - 1}`).setEmoji('◀️').setStyle(ButtonStyle.Secondary).setDisabled(page === 0),
    // customId phải khác 2 nút kia (Discord cấm trùng trong 1 tin)
    new ButtonBuilder().setCustomId('music:queue:page').setLabel(`${page + 1}/${pages}`).setStyle(ButtonStyle.Secondary).setDisabled(true),
    new ButtonBuilder().setCustomId(`music:queue:${page + 1}`).setEmoji('▶️').setStyle(ButtonStyle.Secondary).setDisabled(page === pages - 1),
  );
  return { embeds: [embed], components: [jumpRow, row] };
}

/** Xử lý nút / menu music:*. Trả về true nếu đã xử lý. */
async function handleControl(interaction) {
  if (!(interaction.isButton() || interaction.isStringSelectMenu()) || !interaction.customId.startsWith('music:')) return false;
  const action = interaction.customId.split(':')[1];

  const tr = forGuild(interaction.guild);
  const queue = useMainPlayer().nodes.get(interaction.guildId);
  if (!queue?.currentTrack) {
    await interaction.reply({ content: tr('music.noTrack'), ephemeral: true });
    return true;
  }
  // Xem trang hàng chờ thì không cần ở cùng kênh voice
  if (action === 'queue') {
    await interaction.update(queuePage(queue, tr, Number(interaction.customId.split(':')[2])));
    return true;
  }
  if (interaction.member.voice.channelId !== queue.channel?.id) {
    await interaction.reply({ content: tr('music.sameVoice'), ephemeral: true });
    return true;
  }

  switch (action) {
    case 'jump': {
      const page = Number(interaction.customId.split(':')[2]);
      const track = queue.tracks.find((t) => t.id === interaction.values[0]);
      if (!track) {
        await interaction.update(queuePage(queue, tr, page)); // làm mới menu cho khớp hàng chờ hiện tại
        await interaction.followUp({ content: tr('music.jumpGone'), ephemeral: true });
        break;
      }
      // jump(): gỡ bài khỏi hàng chờ, chèn lên đầu rồi skip -> phát ngay, các bài khác giữ nguyên thứ tự
      queue.node.jump(track);
      await interaction.update(queuePage(queue, tr, page));
      await interaction.followUp(tr('music.jumped', { user: interaction.user, title: track.title }));
      break;
    }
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

module.exports = { controlRow, handleControl, queuePage, volumeBar, MAX_VOLUME };
