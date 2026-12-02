const fs = require('node:fs');
const path = require('node:path');
const { randomInt } = require('node:crypto');
const {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ChannelType, Colors, EmbedBuilder, PermissionFlagsBits, SlashCommandBuilder,
} = require('discord.js');
const { forGuild, describe } = require('../i18n');
const logger = require('../logger');
const config = require('../config');
const { voiceMembers } = require('./members');
const { renderWheel, SPIN_MS } = require('../wheel');

// Running giveaways, keyed by message ID, persisted so they survive a restart.
const FILE = path.resolve(__dirname, '..', '..', 'data', 'giveaways.json');
let store = {};
try {
  store = JSON.parse(fs.readFileSync(FILE, 'utf8'));
} catch {
  store = {};
}
function save() {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(store, null, 2));
  fs.renameSync(`${FILE}.tmp`, FILE);
}

// Finished draws (both kinds), newest last; entries older than GIVEAWAY_HISTORY_DAYS are pruned on every write.
const HISTORY_FILE = path.resolve(__dirname, '..', '..', 'data', 'giveaway-history.json');
let history = [];
try {
  history = JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
} catch {
  history = [];
}

/** Append one draw and drop expired ones. Winners are stored with their name at draw time. */
function record(entry) {
  history.push({ at: Date.now(), ...entry });
  pruneHistory(true);
}

/** Drop entries older than GIVEAWAY_HISTORY_DAYS; writes the file only when something changed (or `force`). */
function pruneHistory(force = false) {
  const cutoff = Date.now() - config.giveawayHistoryDays * 86_400_000;
  const kept = history.filter((h) => h.at >= cutoff);
  if (!force && kept.length === history.length) return;
  history = kept;
  fs.mkdirSync(path.dirname(HISTORY_FILE), { recursive: true });
  fs.writeFileSync(`${HISTORY_FILE}.tmp`, JSON.stringify(history, null, 2));
  fs.renameSync(`${HISTORY_FILE}.tmp`, HISTORY_FILE);
}
// Same schedule as the log cleanup: once at startup, then daily, so expiry doesn't wait for the next draw.
pruneHistory();
setInterval(pruneHistory, 86_400_000).unref();

/** Pick `count` distinct entries uniformly: partial Fisher-Yates with a CSPRNG (no modulo bias). */
function pickWinners(entrants, count) {
  const a = [...entrants];
  const n = Math.min(count, a.length);
  for (let i = 0; i < n; i++) {
    const j = randomInt(i, a.length);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n);
}

function embed(tr, g, extra) {
  return new EmbedBuilder()
    .setColor(Colors.Gold)
    .setTitle(`🎉 ${g.prize}`)
    .setDescription(extra ?? tr('giveaway.body', { ends: Math.floor(g.endsAt / 1000), winners: g.winners, host: `<@${g.hostId}>` })
      + `\n${tr('giveaway.entrants', { count: g.entrants.length })}`);
}

function joinRow(tr, g, disabled = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('giveaway:join')
      .setStyle(ButtonStyle.Success)
      .setEmoji('🎉')
      .setLabel(tr('giveaway.join', { count: g.entrants.length }))
      .setDisabled(disabled),
  );
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function end(client, id) {
  const g = store[id];
  if (!g) return;
  delete store[id];
  save();
  const tr = forGuild(g.guildId);
  try {
    const channel = await client.channels.fetch(g.channelId);
    const msg = await channel.messages.fetch(id);
    // Short on-screen spin: flash random entrants for 3 seconds before revealing.
    if (g.entrants.length) {
      for (let s = 3; s > 0; s--) {
        const flash = g.entrants[randomInt(g.entrants.length)];
        await msg.edit({ embeds: [embed(tr, g, tr('giveaway.spinning', { s, user: `<@${flash}>` }))], components: [joinRow(tr, g, true)] });
        await sleep(1000);
      }
    }
    const winnerIds = pickWinners(g.entrants, g.winners);
    const winners = winnerIds.map((u) => `<@${u}>`);
    const result = winners.length ? tr('giveaway.winners', { list: winners.join(', ') }) : tr('giveaway.noEntrants');
    await msg.edit({ embeds: [embed(tr, g, `${result}\n${tr('giveaway.entrants', { count: g.entrants.length })}`)], components: [joinRow(tr, g, true)] });
    if (winners.length) await msg.reply(tr('giveaway.congrats', { list: winners.join(', '), prize: g.prize }));
    const named = await Promise.all(winnerIds.map((u) => client.users.fetch(u).then((x) => ({ id: u, name: x.displayName }), () => ({ id: u, name: u }))));
    record({ kind: 'button', guildId: g.guildId, channelId: g.channelId, prize: g.prize, hostId: g.hostId, entrants: g.entrants, winners: named });
    logger.info(g.guildId, 'giveaway', `Kết thúc "${g.prize}": ${g.entrants.length} người tham gia, thắng: ${winners.join(', ') || 'không ai'}`);
  } catch (e) {
    logger.warn(g.guildId, 'giveaway', `Không kết thúc được giveaway ${id}:`, e.message);
  }
}

// setTimeout overflows past ~24.8 days, so durations are capped well below that.
const schedule = (client, id) => setTimeout(() => end(client, id), Math.max(0, store[id].endsAt - Date.now()));

/** Re-arm timers after a restart; overdue giveaways end immediately. */
function resume(client) {
  for (const id of Object.keys(store)) schedule(client, id);
}

/** Join/leave toggle on the giveaway button. */
async function handleJoin(interaction) {
  const tr = forGuild(interaction.guild);
  const g = store[interaction.message.id];
  if (!g) return interaction.reply({ content: tr('giveaway.ended'), ephemeral: true });
  const i = g.entrants.indexOf(interaction.user.id);
  if (i === -1) g.entrants.push(interaction.user.id);
  else g.entrants.splice(i, 1);
  save();
  await interaction.update({ embeds: [embed(tr, g)], components: [joinRow(tr, g)] });
  return interaction.followUp({ content: tr(i === -1 ? 'giveaway.joined' : 'giveaway.left'), ephemeral: true });
}

/** /giveaway voice: short countdown, then draw among the (non-bot) members of a voice channel. */
async function voiceRoll(interaction, tr) {
  const channel = interaction.options.getChannel('channel') ?? interaction.member.voice.channel;
  if (!channel) return interaction.reply({ content: tr('members.noVoice'), ephemeral: true });
  const seconds = interaction.options.getInteger('seconds') ?? 5;
  const count = interaction.options.getInteger('winners') ?? 1;
  const base = () => new EmbedBuilder().setColor(Colors.Gold).setTitle(tr('giveaway.voiceTitle', { channel: channel.name }));

  const ends = Math.floor(Date.now() / 1000) + seconds;
  await interaction.reply({ embeds: [base().setDescription(tr('giveaway.voiceCountdown', { ends, winners: count }))] });
  await sleep(seconds * 1000);

  // Snapshot at draw time, so people who joined during the countdown are included.
  const members = (await voiceMembers(interaction.guild, channel.id)).filter((m) => !m.user.bot);
  if (!members.length) return interaction.editReply({ embeds: [base().setDescription(tr('giveaway.noEntrants'))] });
  const winners = pickWinners(members, count);

  // The draw is already decided above; the wheel GIF is only the animation and stops on the first winner.
  // One upload instead of repeated edits: Discord plays the GIF smoothly, while edits are rate limited (~1/s).
  const names = members.map((m) => m.displayName);
  const gif = await renderWheel(names, members.indexOf(winners[0]));
  await interaction.editReply({
    embeds: [base().setDescription(tr('giveaway.spinningWheel', { count: members.length })).setImage('attachment://wheel.gif')],
    files: [new AttachmentBuilder(gif, { name: 'wheel.gif' })],
  });
  await sleep(SPIN_MS + 1500); // + time for clients to download the GIF before the result spoils it

  const list = winners.map((m) => `${m}`).join(', ');
  record({
    kind: 'voice', guildId: interaction.guildId, channelId: channel.id, prize: null, hostId: interaction.user.id,
    entrants: members.map((m) => m.id), winners: winners.map((m) => ({ id: m.id, name: m.displayName })),
  });
  return interaction.followUp(`${tr('giveaway.voiceCongrats', { list })}\n${tr('giveaway.entrants', { count: members.length })}`);
}

/** /giveaway history: this guild's most recent draws (ephemeral). */
function showHistory(interaction, tr) {
  const lines = history
    .filter((h) => h.guildId === interaction.guildId)
    .slice(-10)
    .reverse()
    .map((h, i) => tr('giveaway.historyLine', {
      n: i + 1,
      at: Math.floor(h.at / 1000),
      what: h.kind === 'voice' ? `🔊 <#${h.channelId}>` : `🎁 **${h.prize}**`,
      count: h.entrants.length,
      // Mentions render as name pills (names may contain commas) and never ping inside embeds.
      winners: h.winners.map((w) => `<@${w.id}>`).join(' ') || tr('giveaway.historyNoWinner'),
    }));
  const embed = new EmbedBuilder()
    .setColor(Colors.Gold)
    .setTitle(tr('giveaway.historyTitle', { days: config.giveawayHistoryDays }))
    .setDescription(lines.join('\n\n').slice(0, 4000) || tr('giveaway.historyEmpty'));
  return interaction.reply({ embeds: [embed], ephemeral: true });
}

module.exports = [
  {
    data: describe(new SlashCommandBuilder().setName('giveaway'), 'cmd.giveaway')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .setDMPermission(false)
      .addSubcommand((sc) => describe(sc.setName('start'), 'cmd.giveaway.start')
        .addStringOption((o) => describe(o.setName('prize'), 'cmd.giveaway.prize').setMaxLength(200).setRequired(true))
        .addIntegerOption((o) => describe(o.setName('minutes'), 'cmd.giveaway.minutes').setMinValue(1).setMaxValue(20160).setRequired(true))
        .addIntegerOption((o) => describe(o.setName('winners'), 'cmd.giveaway.winners').setMinValue(1).setMaxValue(20)))
      .addSubcommand((sc) => describe(sc.setName('roll'), 'cmd.giveaway.roll')
        .addStringOption((o) => describe(o.setName('giveaway'), 'cmd.giveaway.pick').setAutocomplete(true).setRequired(true)))
      .addSubcommand((sc) => describe(sc.setName('voice'), 'cmd.giveaway.voice')
        .addChannelOption((o) => describe(o.setName('channel'), 'cmd.members.channel').addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice))
        .addIntegerOption((o) => describe(o.setName('winners'), 'cmd.giveaway.winners').setMinValue(1).setMaxValue(20))
        .addIntegerOption((o) => describe(o.setName('seconds'), 'cmd.giveaway.seconds').setMinValue(0).setMaxValue(60)))
      .addSubcommand((sc) => describe(sc.setName('history'), 'cmd.giveaway.history')),
    // Lists this guild's running giveaways for /giveaway roll; value = giveaway message ID.
    async autocomplete(interaction) {
      const q = interaction.options.getFocused().toLowerCase();
      const choices = Object.entries(store)
        .filter(([, g]) => g.guildId === interaction.guildId && g.prize.toLowerCase().includes(q))
        .sort(([, a], [, b]) => a.endsAt - b.endsAt)
        .slice(0, 25)
        .map(([id, g]) => ({ name: `${g.prize.slice(0, 80)} (${g.entrants.length} 👤)`, value: id }));
      return interaction.respond(choices);
    },
    async execute(interaction) {
      const tr = forGuild(interaction.guild);
      if (interaction.options.getSubcommand() === 'voice') return voiceRoll(interaction, tr);
      if (interaction.options.getSubcommand() === 'history') return showHistory(interaction, tr);
      if (interaction.options.getSubcommand() === 'roll') {
        const id = interaction.options.getString('giveaway', true);
        if (store[id]?.guildId !== interaction.guildId) return interaction.reply({ content: tr('giveaway.notFound'), ephemeral: true });
        await interaction.reply({ content: tr('giveaway.rolling', { prize: store[id].prize }), ephemeral: true });
        return end(interaction.client, id); // the pending timer finds the entry gone and does nothing
      }
      const minutes = interaction.options.getInteger('minutes', true);
      const g = {
        guildId: interaction.guild.id,
        channelId: interaction.channelId,
        hostId: interaction.user.id,
        prize: interaction.options.getString('prize', true),
        winners: interaction.options.getInteger('winners') ?? 1,
        endsAt: Date.now() + minutes * 60_000,
        entrants: [],
      };
      const msg = await interaction.reply({ embeds: [embed(tr, g)], components: [joinRow(tr, g)], fetchReply: true });
      store[msg.id] = g;
      save();
      schedule(interaction.client, msg.id);
    },
  },
];
module.exports.handleJoin = handleJoin;
module.exports.resume = resume;
module.exports.pickWinners = pickWinners;
