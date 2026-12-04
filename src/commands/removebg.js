const {
  ActionRowBuilder,
  ApplicationCommandType,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContextMenuCommandBuilder,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');
const { forGuild, describe, t } = require('../i18n');
const logger = require('../logger');
const { removeBackground, toEmoji, toSticker } = require('../bgremove');

const MAX_BYTES = 10 * 1024 * 1024;
const ERROR_KEYS = { NO_SUBJECT: 'removebg.noSubject', BAD_IMAGE: 'removebg.badImage' };
// Discord API error codes
const DISCORD_ERRORS = { 30008: 'removebg.emojiFull', 30039: 'removebg.stickerFull', 50013: 'removebg.botNoPermission', 50035: 'removebg.badName', 10008: 'removebg.gone' };

/** Emoji names allow only a-z, 0-9 and _ (2-32 chars); accents are stripped. Null if too short. */
function emojiName(raw) {
  const name = raw
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return name.length >= 2 ? name : null;
}

async function download(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw Object.assign(new Error(`download ${res.status}`), { code: 'BAD_IMAGE' });
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_BYTES) throw Object.assign(new Error('too large'), { code: 'BAD_IMAGE' });
  return buf;
}

const isImage = (a) => a && a.contentType?.startsWith('image/') && a.size <= MAX_BYTES;

/** Shared by the slash command and the context menu: run the cut-out and post the result with buttons. */
async function cutAndReply(interaction, url, outline) {
  const tr = forGuild(interaction.guild);
  await interaction.deferReply();
  try {
    const png = await removeBackground(await download(url), { outline });
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('removebg:emoji').setStyle(ButtonStyle.Secondary).setEmoji('😀').setLabel(tr('removebg.addEmoji')),
      new ButtonBuilder().setCustomId('removebg:sticker').setStyle(ButtonStyle.Secondary).setEmoji('🏷️').setLabel(tr('removebg.addSticker')),
    );
    return await interaction.editReply({
      content: tr('removebg.done'),
      files: [new AttachmentBuilder(png, { name: 'removebg.png' })],
      components: [row],
    });
  } catch (e) {
    if (!ERROR_KEYS[e.code]) logger.warn(interaction.guild, 'removebg', `Tách nền lỗi: ${e.message}`);
    return interaction.editReply(tr(ERROR_KEYS[e.code] ?? 'removebg.failed'));
  }
}

async function handleComponent(interaction) {
  const tr = forGuild(interaction.guild);
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuildExpressions)) {
    return interaction.reply({ content: tr('removebg.noPermission'), ephemeral: true });
  }
  const [, action, messageId] = interaction.customId.split(':');

  if (interaction.isButton()) {
    const sticker = action === 'sticker';
    const input = new TextInputBuilder()
      .setCustomId('name')
      .setLabel(tr(sticker ? 'removebg.stickerName' : 'removebg.emojiName'))
      .setStyle(TextInputStyle.Short)
      .setMinLength(2)
      .setMaxLength(sticker ? 30 : 32)
      .setRequired(true);
    const modal = new ModalBuilder()
      .setCustomId(`removebg:${sticker ? 'stickerModal' : 'emojiModal'}:${interaction.message.id}`)
      .setTitle(tr(sticker ? 'removebg.addSticker' : 'removebg.addEmoji'))
      .addComponents(new ActionRowBuilder().addComponents(input));
    return interaction.showModal(modal);
  }

  // Modal submit: read the image back from the bot's own reply (stateless)
  await interaction.deferReply({ ephemeral: true });
  const sticker = action === 'stickerModal';
  const raw = interaction.fields.getTextInputValue('name').trim();
  const name = sticker ? raw : emojiName(raw);
  if (!name || name.length < 2) return interaction.editReply(tr('removebg.badName'));
  try {
    let url;
    try {
      const msg = await interaction.channel.messages.fetch(messageId);
      url = [...msg.attachments.values()][0]?.url;
    } catch {
      url = null;
    }
    if (!url) return await interaction.editReply(tr('removebg.gone'));
    const png = await download(url);
    if (sticker) {
      await interaction.guild.stickers.create({ file: await toSticker(png), name, tags: '🙂' });
      logger.info(interaction.guild, 'removebg', `${interaction.user.tag} (${interaction.user.id}) thêm sticker "${name}"`);
      return await interaction.editReply(tr('removebg.stickerAdded', { name }));
    }
    const emoji = await interaction.guild.emojis.create({ attachment: await toEmoji(png), name });
    logger.info(interaction.guild, 'removebg', `${interaction.user.tag} (${interaction.user.id}) thêm emoji "${name}"`);
    return await interaction.editReply(tr('removebg.emojiAdded', { emoji: emoji.toString() }));
  } catch (e) {
    const key = DISCORD_ERRORS[e.code];
    if (!key) logger.warn(interaction.guild, 'removebg', `Thêm ${sticker ? 'sticker' : 'emoji'} lỗi: ${e.message}`);
    return interaction.editReply(tr(key ?? 'removebg.failed'));
  }
}

module.exports = [
  {
    data: describe(new SlashCommandBuilder().setName('removebg'), 'cmd.removebg')
      .setDMPermission(false)
      .addAttachmentOption((o) => describe(o.setName('image'), 'cmd.removebg.image').setRequired(true))
      .addBooleanOption((o) => describe(o.setName('outline'), 'cmd.removebg.outline')),
    async execute(interaction) {
      const att = interaction.options.getAttachment('image', true);
      if (!isImage(att)) return interaction.reply({ content: forGuild(interaction.guild)('removebg.notImage'), ephemeral: true });
      return cutAndReply(interaction, att.url, interaction.options.getBoolean('outline') ?? true);
    },
  },
  {
    // Message context menu: Apps -> Remove background (always with outline: menus have no options)
    data: new ContextMenuCommandBuilder()
      .setName('Remove background')
      .setNameLocalizations({ vi: t('vi', 'ctx.removebg') })
      .setType(ApplicationCommandType.Message)
      .setDMPermission(false),
    async execute(interaction) {
      const msg = interaction.targetMessage;
      const embed = msg.embeds.find((e) => e.image || e.thumbnail);
      const url = [...msg.attachments.values()].find(isImage)?.url ?? (embed?.image ?? embed?.thumbnail)?.url;
      if (!url) return interaction.reply({ content: forGuild(interaction.guild)('removebg.notImage'), ephemeral: true });
      return cutAndReply(interaction, url, true);
    },
  },
];
module.exports.handleComponent = handleComponent;
module.exports.emojiName = emojiName;
