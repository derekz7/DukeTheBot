const { Colors, EmbedBuilder, SlashCommandBuilder } = require('discord.js');
const { forGuild, describe } = require('../i18n');

// Nhóm lệnh hiển thị trong /help. Mô tả lấy từ key i18n 'cmd.<lệnh>' (subcommand: 'cmd.<lệnh>.<sub>').
// Lệnh mới chưa xếp nhóm sẽ tự rơi vào nhóm "Khác".
const GROUPS = [
  ['help.music', ['play', 'skip', 'stop', 'pause', 'resume', 'queue', 'nowplaying', 'volume', 'loop', 'shuffle', 'clearqueue']],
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
      // Only slash commands: context menu commands have no description and can't be typed as /name.
      const others = [...interaction.client.commands]
        .filter(([n, c]) => !grouped.has(n) && c.data instanceof SlashCommandBuilder)
        .map(([n]) => n);
      // removebg gets its own help text so it can mention the right-click menu.
      const line = (cmd) => `\`/${cmd}\` — ${tr(cmd === 'removebg' ? 'help.removebg' : `cmd.${cmd.replace(' ', '.')}`)}`;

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
