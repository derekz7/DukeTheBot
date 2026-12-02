const {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, PermissionFlagsBits, RESTJSONErrorCodes,
  SlashCommandBuilder,
} = require('discord.js');
const { forGuild, describe } = require('../i18n');

/**
 * Every member holding `roleId`, fetched over REST (the bot has no GuildMembers gateway intent,
 * so the cache is incomplete). Needs "Server Members Intent" enabled in the Developer Portal.
 * shortcut: pages 1000 members per request, slow on servers with tens of thousands of members.
 */
async function roleMembers(guild, roleId) {
  const out = [];
  let after;
  for (;;) {
    const page = await guild.members.list({ limit: 1000, after, cache: false });
    for (const m of page.values()) if (roleId === guild.id || m.roles.cache.has(roleId)) out.push(m);
    if (page.size < 1000) break;
    after = page.lastKey();
  }
  return out;
}

/** Members in a voice channel, from the voice-state cache (GuildVoiceStates intent, no privileged intent). */
function voiceMembers(guild, channelId) {
  const states = guild.voiceStates.cache.filter((s) => s.channelId === channelId);
  // A state may lack a cached member; fetching one member by ID needs no privileged intent.
  return Promise.all(states.map((s) => s.member ?? guild.members.fetch(s.id)));
}

/**
 * Resolve the list for `kind` ('role' | 'voice') and target ID; replies with an error and returns null
 * when it can't. Shared by the command and the copy button (stateless: the button carries kind + ID).
 */
async function load(interaction, kind, id, tr) {
  try {
    const members = kind === 'voice' ? await voiceMembers(interaction.guild, id) : await roleMembers(interaction.guild, id);
    return members.sort((a, b) => a.displayName.localeCompare(b.displayName));
  } catch (e) {
    if (e.code === RESTJSONErrorCodes.MissingAccess) {
      await interaction.editReply(tr('members.noIntent'));
      return null;
    }
    throw e;
  }
}

/** "Copy" button: sends the list as plain text (code block, or a .txt file when too long). */
async function handleCopy(interaction) {
  const tr = forGuild(interaction.guild);
  const [, , kind, id] = interaction.customId.split(':');
  await interaction.deferReply({ ephemeral: true });
  const members = await load(interaction, kind, id, tr);
  if (!members) return;
  // displayName = server nickname, else global display name, else username.
  const text = members.map((m) => (kind === 'voice' ? m.displayName : `${m.displayName} (${m.user.username})`)).join('\n') || '-';
  if (text.length <= 1900) return interaction.editReply(`\`\`\`\n${text}\n\`\`\``);
  return interaction.editReply({ files: [new AttachmentBuilder(Buffer.from(text, 'utf8'), { name: 'members.txt' })] });
}

module.exports = [
  {
    data: describe(new SlashCommandBuilder().setName('members'), 'cmd.members')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .setDMPermission(false)
      .addSubcommand((sc) => describe(sc.setName('role'), 'cmd.members.byRole')
        .addRoleOption((o) => describe(o.setName('role'), 'cmd.members.role').setRequired(true)))
      .addSubcommand((sc) => describe(sc.setName('voice'), 'cmd.members.voice')
        .addChannelOption((o) => describe(o.setName('channel'), 'cmd.members.channel')
          .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice))),
    async execute(interaction) {
      const tr = forGuild(interaction.guild);
      const kind = interaction.options.getSubcommand();
      let target;
      if (kind === 'role') {
        target = interaction.options.getRole('role', true);
      } else {
        target = interaction.options.getChannel('channel') ?? interaction.member.voice.channel;
        if (!target) return interaction.reply({ content: tr('members.noVoice'), ephemeral: true });
      }
      await interaction.deferReply({ ephemeral: true });
      const members = await load(interaction, kind, target.id, tr);
      if (!members) return;

      // Embed description caps at 4096 chars; list as many mentions as fit, then "+N more".
      let desc = '';
      let shown = 0;
      for (const m of members) {
        const line = `${m}\n`;
        if (desc.length + line.length > 3900) break;
        desc += line;
        shown++;
      }
      if (shown < members.length) desc += tr('members.more', { count: members.length - shown });

      const embed = new EmbedBuilder()
        .setColor(kind === 'role' ? target.color || null : null)
        .setTitle(tr(kind === 'role' ? 'members.title' : 'members.voiceTitle', { role: target.name, channel: target.name, count: members.length }))
        .setDescription(desc || tr(kind === 'role' ? 'members.empty' : 'members.voiceEmpty'));
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`members:copy:${kind}:${target.id}`).setStyle(ButtonStyle.Secondary).setEmoji('📋').setLabel(tr('members.copy')),
      );
      return interaction.editReply({ embeds: [embed], components: members.length ? [row] : [] });
    },
  },
];
module.exports.handleCopy = handleCopy;
module.exports.voiceMembers = voiceMembers;
