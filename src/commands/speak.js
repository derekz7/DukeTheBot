const { SlashCommandBuilder } = require('discord.js');
const { useMainPlayer } = require('discord-player');
const { forGuild, describe, choice } = require('../i18n');
const logger = require('../logger');
const tts = require('../music/tts');

const MAX_LENGTH = 300;

/** Lý do không đọc được (key i18n + params) hoặc null nếu đọc được. */
function blocker(interaction, vc) {
  if (useMainPlayer().nodes.get(interaction.guildId)) return ['speak.musicPlaying'];
  const current = tts.channelOf(interaction.guildId);
  if (current && current !== vc.id) return ['speak.busyElsewhere', { channel: `<#${current}>` }];
  return null;
}

module.exports = [
  {
    data: describe(new SlashCommandBuilder().setName('speak'), 'cmd.speak')
      .addStringOption((o) =>
        describe(o.setName('text'), 'cmd.speak.text').setRequired(true).setMaxLength(MAX_LENGTH),
      )
      .addStringOption((o) =>
        describe(o.setName('voice'), 'cmd.speak.voice')
          .setRequired(true)
          .addChoices(choice('cmd.speak.voice.male', 'male'), choice('cmd.speak.voice.female', 'female')),
      ),
    async execute(interaction) {
      const tr = forGuild(interaction.guild);
      const vc = interaction.member.voice.channel;
      if (!vc) return interaction.reply({ content: tr('music.joinVoice'), ephemeral: true });

      const blocked = blocker(interaction, vc);
      if (blocked) return interaction.reply({ content: tr(...blocked), ephemeral: true });

      await interaction.deferReply({ ephemeral: true });
      const text = interaction.options.getString('text', true);
      const gender = interaction.options.getString('voice', true);
      try {
        const buf = await tts.synthesize(tr.lang, gender, text);
        // Trong lúc tạo giọng có thể đã có người /play hoặc /speak ở kênh khác -> kiểm tra lại
        const late = blocker(interaction, vc);
        if (late) return interaction.editReply(tr(...late));
        tts.enqueue(vc, buf);
        logger.info(interaction.guild, 'tts', `${interaction.user.tag} (${gender}) @${vc.name}: ${text}`);
        return interaction.editReply(tr('speak.queued'));
      } catch (e) {
        logger.error(interaction.guild, 'tts', `Lỗi đọc cho ${interaction.user.tag}:`, e);
        return interaction.editReply(tr('speak.failed', { error: e.message }));
      }
    },
  },
];
