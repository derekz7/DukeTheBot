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

// Request only the permissions the bot needs (never Administrator)
const PERMISSIONS = [
  P.ViewChannel,
  P.SendMessages,
  P.EmbedLinks,
  P.AttachFiles, // /repost videos, /valorant card, giveaway wheel, /removebg
  P.CreateGuildExpressions, // /removebg: add emojis and stickers
  P.ManageGuildExpressions, // older servers/docs only know this one
  P.ReadMessageHistory,
  P.ManageMessages, // delete spam, /clear
  P.ManageChannels, // create/delete ticket channels
  P.ModerateMembers, // timeout
  P.BanMembers, // Ban button in tickets
  P.Connect, // music
  P.Speak,
  P.PinMessages, // pin the warning panel (split from Manage Messages)
].filter((p) => p !== undefined); // in case this discord.js version lacks a flag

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
