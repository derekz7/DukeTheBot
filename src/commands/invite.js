const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Colors,
  EmbedBuilder,
  OAuth2Scopes,
  PermissionFlagsBits: P,
  SlashCommandBuilder,
} = require('discord.js');
const { forGuild, describe } = require('../i18n');

// Chỉ xin đúng các quyền bot cần (KHÔNG xin Administrator)
const PERMISSIONS = [
  P.ViewChannel,
  P.SendMessages,
  P.EmbedLinks,
  P.ReadMessageHistory,
  P.ManageMessages, // xoá tin spam, /clear, ghim bảng cảnh báo
  P.ManageChannels, // tạo/xoá kênh ticket
  P.ModerateMembers, // timeout
  P.BanMembers, // nút Ban trong ticket
  P.Connect, // nhạc
  P.Speak,
  P.PinMessages, // ghim bảng cảnh báo (quyền mới, tách khỏi Manage Messages)
].filter((p) => p !== undefined); // phòng trường hợp phiên bản discord.js chưa có quyền này

module.exports = [
  {
    data: describe(new SlashCommandBuilder().setName('invite'), 'cmd.invite'),
    async execute(interaction) {
      const tr = forGuild(interaction.guild);
      const url = interaction.client.generateInvite({
        scopes: [OAuth2Scopes.Bot, OAuth2Scopes.ApplicationsCommands],
        permissions: PERMISSIONS,
      });

      const embed = new EmbedBuilder()
        .setColor(Colors.Blurple)
        .setTitle(tr('invite.title', { name: interaction.client.user.username }))
        .setThumbnail(interaction.client.user.displayAvatarURL())
        .setDescription(tr('invite.body'));

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(url).setLabel(tr('invite.button')).setEmoji('➕'),
      );

      return interaction.reply({ embeds: [embed], components: [row], ephemeral: true });
    },
  },
];
