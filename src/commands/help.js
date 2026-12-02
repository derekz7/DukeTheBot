const { Colors, EmbedBuilder, SlashCommandBuilder } = require('discord.js');
const { forGuild, describe } = require('../i18n');

// Nhóm lệnh hiển thị trong /help. Mô tả lấy từ key i18n 'cmd.<lệnh>' (subcommand: 'cmd.<lệnh>.<sub>').
// Lệnh mới chưa xếp nhóm sẽ tự rơi vào nhóm "Khác".
const GROUPS = [
  ['help.music', ['play', 'skip', 'stop', 'pause', 'resume', 'queue', 'nowplaying', 'volume', 'loop', 'shuffle']],
  ['help.voice', ['speak']],
  ['help.moderation', ['timeout', 'untimeout', 'clear']],
  ['help.admin', ['setup spamcatch', 'setup antispam', 'setup language', 'setup view', 'setup disable']],
];
const OTHER = 'help.other';

module.exports = [
  {
    data: describe(new SlashCommandBuilder().setName('help'), 'cmd.help'),
    async execute(interaction) {
      const tr = forGuild(interaction.guild);
      const grouped = new Set(GROUPS.flatMap(([, cmds]) => cmds.map((c) => c.split(' ')[0])));
      const others = [...interaction.client.commands.keys()].filter((n) => !grouped.has(n));
      const line = (cmd) => `\`/${cmd}\` — ${tr(`cmd.${cmd.replace(' ', '.')}`)}`;

      const embed = new EmbedBuilder()
        .setColor(Colors.Blurple)
        .setTitle(tr('help.title', { name: interaction.client.user.username }))
        .setDescription(tr('help.description'))
        .addFields(
          [...GROUPS, [OTHER, others]].map(([key, cmds]) => ({ name: tr(key), value: cmds.map(line).join('\n') })),
        );
      return interaction.reply({ embeds: [embed], ephemeral: true });
    },
  },
];
