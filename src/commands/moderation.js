const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { sendLog } = require('../utils');

module.exports = [
  {
    data: new SlashCommandBuilder()
      .setName('timeout')
      .setDescription('Timeout một thành viên')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .setDMPermission(false)
      .addUserOption((o) => o.setName('user').setDescription('Thành viên').setRequired(true))
      .addIntegerOption((o) =>
        o.setName('minutes').setDescription('Số phút (tối đa 40320)').setMinValue(1).setMaxValue(40320).setRequired(true),
      )
      .addStringOption((o) => o.setName('reason').setDescription('Lý do')),
    async execute(interaction) {
      const member = interaction.options.getMember('user');
      const minutes = interaction.options.getInteger('minutes', true);
      const reason = interaction.options.getString('reason') ?? 'Không có lý do';
      if (!member) return interaction.reply({ content: '❌ Không tìm thấy thành viên.', ephemeral: true });
      if (!member.moderatable) return interaction.reply({ content: '❌ Bot không thể timeout người này.', ephemeral: true });
      await member.timeout(minutes * 60_000, `${reason} (bởi ${interaction.user.tag})`);
      await sendLog(interaction.guild, { content: `🔇 ${interaction.user} timeout ${member} ${minutes} phút. Lý do: ${reason}` });
      return interaction.reply(`🔇 Đã timeout ${member} trong **${minutes} phút**. Lý do: ${reason}`);
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('untimeout')
      .setDescription('Gỡ timeout cho thành viên')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .setDMPermission(false)
      .addUserOption((o) => o.setName('user').setDescription('Thành viên').setRequired(true)),
    async execute(interaction) {
      const member = interaction.options.getMember('user');
      if (!member) return interaction.reply({ content: '❌ Không tìm thấy thành viên.', ephemeral: true });
      if (!member.isCommunicationDisabled()) return interaction.reply({ content: 'Người này không bị timeout.', ephemeral: true });
      await member.timeout(null, `Gỡ bởi ${interaction.user.tag}`);
      await sendLog(interaction.guild, { content: `🔊 ${interaction.user} gỡ timeout cho ${member}` });
      return interaction.reply(`🔊 Đã gỡ timeout cho ${member}.`);
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('clear')
      .setDescription('Xoá tin nhắn trong kênh')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .setDMPermission(false)
      .addIntegerOption((o) => o.setName('amount').setDescription('Số tin (1-100)').setMinValue(1).setMaxValue(100).setRequired(true))
      .addUserOption((o) => o.setName('user').setDescription('Chỉ xoá tin của người này')),
    async execute(interaction) {
      const amount = interaction.options.getInteger('amount', true);
      const user = interaction.options.getUser('user');
      await interaction.deferReply({ ephemeral: true });
      let messages = await interaction.channel.messages.fetch({ limit: 100 });
      if (user) messages = messages.filter((m) => m.author.id === user.id);
      const toDelete = [...messages.values()].slice(0, amount);
      const deleted = await interaction.channel.bulkDelete(toDelete, true); // bỏ qua tin > 14 ngày
      return interaction.editReply(`🧹 Đã xoá ${deleted.size} tin nhắn.`);
    },
  },
];
