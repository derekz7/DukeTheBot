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
    data: new SlashCommandBuilder().setName('invite').setDescription('Lấy link mời bot vào server khác'),
    async execute(interaction) {
      const url = interaction.client.generateInvite({
        scopes: [OAuth2Scopes.Bot, OAuth2Scopes.ApplicationsCommands],
        permissions: PERMISSIONS,
      });

      const embed = new EmbedBuilder()
        .setColor(Colors.Blurple)
        .setTitle(`Mời ${interaction.client.user.username} vào server của bạn`)
        .setThumbnail(interaction.client.user.displayAvatarURL())
        .setDescription(
          [
            'Bấm nút bên dưới, chọn server (bạn cần quyền **Manage Server**) rồi bấm **Authorize**.',
            '',
            '**Sau khi mời:**',
            '1. Vào *Server Settings → Roles*, kéo role của bot lên **trên role thành viên** (dưới role admin) — nếu không bot sẽ không timeout được ai.',
            '2. Gõ `/setup spamcatch` để bật kênh bẫy spam + ticket.',
            '3. Nghe nhạc: vào kênh voice và gõ `/play`.',
          ].join('\n'),
        );

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(url).setLabel('Mời bot').setEmoji('➕'),
      );

      return interaction.reply({ embeds: [embed], components: [row], ephemeral: true });
    },
  },
];
