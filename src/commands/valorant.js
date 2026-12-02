const { Colors, EmbedBuilder, SlashCommandBuilder } = require('discord.js');
const config = require('../config');
const { forGuild, describe } = require('../i18n');
const logger = require('../logger');

// API không chính thức của HenrikDev (https://docs.henrikdev.xyz), cần key trong VALORANT_API_KEY
const API = 'https://api.henrikdev.xyz/valorant';
// Ảnh (icon rank, agent, thẻ người chơi) lấy từ CDN công khai valorant-api.com theo id HenrikDev trả về
const MEDIA = 'https://media.valorant-api.com';
const TIER_SET = '03621f52-342b-cf4e-4f86-9350a49c6d04'; // bộ icon rank hiện tại
const REGIONS = ['ap', 'eu', 'na', 'kr', 'br', 'latam'];
const MATCH_COUNT = 5;

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function henrik(path) {
  const res = await fetch(`${API}${path}`, {
    headers: { Authorization: config.valorantApiKey },
    signal: AbortSignal.timeout(15_000),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, body?.errors?.[0]?.message ?? res.statusText);
  return body.data;
}

module.exports = [
  {
    data: describe(new SlashCommandBuilder().setName('valorant'), 'cmd.valorant')
      .addStringOption((o) => describe(o.setName('riotid'), 'cmd.valorant.riotid').setRequired(true))
      .addStringOption((o) =>
        describe(o.setName('region'), 'cmd.valorant.region')
          // Mã vùng của Riot, giống nhau ở mọi ngôn ngữ nên không qua i18n
          .addChoices(...REGIONS.map((r) => ({ name: r.toUpperCase(), value: r }))),
      ),
    async execute(interaction) {
      const tr = forGuild(interaction.guild);
      if (!config.valorantApiKey) return interaction.reply({ content: tr('val.notConfigured'), ephemeral: true });

      const riotId = interaction.options.getString('riotid', true).trim();
      const hash = riotId.lastIndexOf('#');
      const name = riotId.slice(0, hash).trim();
      const tag = riotId.slice(hash + 1).trim();
      if (hash < 1 || !name || !tag) return interaction.reply({ content: tr('val.badRiotId'), ephemeral: true });
      await interaction.deferReply();
      const who = `${encodeURIComponent(name)}/${encodeURIComponent(tag)}`;
      let region = interaction.options.getString('region');
      try {
        const account = await henrik(`/v2/account/${who}`);
        // Không chọn vùng -> dùng vùng thật của tài khoản (sai vùng thì API trận đấu trả 500)
        region = region ?? (REGIONS.includes(account.region) ? account.region : 'ap');
        // Rank / trận đấu lỗi riêng thì vẫn hiện phần còn lại; chỉ bị giới hạn tốc độ (429) mới báo lỗi
        const soft = (fallback) => (e) => {
          if (e.status === 429) throw e;
          if (e.status !== 404) logger.warn(interaction.guild, 'valorant', `${riotId} (${region}): ${e.status} ${e.message}`);
          return fallback;
        };
        const [mmr, matches] = await Promise.all([
          henrik(`/v3/mmr/${region}/pc/${who}`).catch(soft(null)),
          henrik(`/v4/matches/${region}/pc/${who}?mode=competitive&size=${MATCH_COUNT}`).catch(soft([])),
        ]);
        return interaction.editReply({ embeds: [profileEmbed(tr, account, mmr, matches ?? [], region)] });
      } catch (e) {
        if (e.status === 404) return interaction.editReply(tr('val.notFound', { riotId }));
        if (e.status === 429) return interaction.editReply(tr('val.rateLimited'));
        logger.error(interaction.guild, 'valorant', `Tra "${riotId}" (${region}) lỗi:`, e);
        return interaction.editReply(tr('val.apiError', { error: e.message }));
      }
    },
  },
];

function profileEmbed(tr, account, mmr, matches, region) {
  const riotId = `${account.name}#${account.tag}`;
  const cur = mmr?.current;
  const ranked = cur?.tier?.id > 0;
  const sign = (n) => (n > 0 ? `+${n}` : `${n}`);

  const embed = new EmbedBuilder()
    .setColor(Colors.Red)
    .setAuthor({
      name: riotId,
      iconURL: account.card ? `${MEDIA}/playercards/${account.card}/smallart.png` : undefined,
      url: `https://tracker.gg/valorant/profile/riot/${encodeURIComponent(riotId)}/overview`,
    })
    .addFields(
      {
        name: tr('val.rank'),
        value: ranked ? `**${cur.tier.name}** — ${cur.rr} RR (${sign(cur.last_change)})` : tr('val.unranked'),
        inline: true,
      },
      {
        name: tr('val.peak'),
        value: mmr?.peak?.tier?.id > 0 ? `${mmr.peak.tier.name} (${mmr.peak.season?.short ?? '?'})` : '—',
        inline: true,
      },
      { name: tr('val.level'), value: `${account.account_level} · ${region.toUpperCase()}`, inline: true },
    )
    .setFooter({ text: tr('val.footer') });
  if (ranked) embed.setThumbnail(`${MEDIA}/competitivetiers/${TIER_SET}/${cur.tier.id}/largeicon.png`);

  // Chỉ số của chính người được tra trong từng trận
  const rows = matches
    .map((m) => ({ m, p: m.players?.find((p) => p.puuid === account.puuid) }))
    .filter((x) => x.p);
  if (!rows.length) return embed.addFields({ name: tr('val.recent', { count: 0 }), value: tr('val.noMatches') });

  let k = 0, d = 0, a = 0, hs = 0, shots = 0, wins = 0;
  const lines = rows.map(({ m, p }) => {
    const s = p.stats;
    k += s.kills; d += s.deaths; a += s.assists;
    hs += s.headshots; shots += s.headshots + s.bodyshots + s.legshots;
    const team = m.teams?.find((t) => t.team_id === p.team_id);
    const other = m.teams?.find((t) => t.team_id !== p.team_id);
    const draw = team && other && team.rounds.won === other.rounds.won;
    if (team?.won) wins++;
    const icon = draw ? '➖' : team?.won ? '✅' : '❌';
    const score = team ? ` · ${team.rounds.won}-${team.rounds.lost}` : '';
    return `${icon} **${p.agent.name}** · ${m.metadata.map.name}${score} · \`${s.kills}/${s.deaths}/${s.assists}\``;
  });
  const summary = tr('val.summary', {
    kd: (k / Math.max(d, 1)).toFixed(2),
    kda: `${(k / rows.length).toFixed(1)}/${(d / rows.length).toFixed(1)}/${(a / rows.length).toFixed(1)}`,
    hs: shots ? Math.round((hs / shots) * 100) : 0,
    wins,
    total: rows.length,
  });
  return embed.addFields({ name: tr('val.recent', { count: rows.length }), value: `${lines.join('\n')}\n\n${summary}` });
}
