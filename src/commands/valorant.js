const { AttachmentBuilder, Colors, EmbedBuilder, SlashCommandBuilder } = require('discord.js');
const config = require('../config');
const { renderCard } = require('../valorantCard');
const { forGuild, describe } = require('../i18n');
const logger = require('../logger');

// API không chính thức của HenrikDev (https://docs.henrikdev.xyz), cần key trong VALORANT_API_KEY
const API = 'https://api.henrikdev.xyz/valorant';
// Ảnh (icon rank, agent, thẻ người chơi) lấy từ CDN công khai valorant-api.com theo id HenrikDev trả về
const MEDIA = 'https://media.valorant-api.com';
const TIER_SET = '03621f52-342b-cf4e-4f86-9350a49c6d04'; // bộ icon rank hiện tại
const REGIONS = ['ap', 'eu', 'na', 'kr', 'br', 'latam'];
const MATCH_COUNT = 10; // API caps v4 matches at 10

// Agent uuid -> role name; HenrikDev matches don't include the role. Cached for the process lifetime.
let rolesCache;
async function agentRoles() {
  if (rolesCache) return rolesCache;
  try {
    const res = await fetch('https://valorant-api.com/v1/agents?isPlayableCharacter=true', { signal: AbortSignal.timeout(10_000) });
    const { data } = await res.json();
    rolesCache = new Map(data.map((a) => [a.uuid, a.role?.displayName]));
    return rolesCache;
  } catch {
    return new Map(); // not cached, so the next lookup retries; the role table is just empty
  }
}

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
        const [mmr, matches, roles] = await Promise.all([
          henrik(`/v3/mmr/${region}/pc/${who}`).catch(soft(null)),
          henrik(`/v4/matches/${region}/pc/${who}?mode=competitive&size=${MATCH_COUNT}`).catch(soft([])),
          agentRoles(),
        ]);
        return interaction.editReply(await profileReply(tr, account, mmr, matches ?? [], region, roles));
      } catch (e) {
        if (e.status === 404) return interaction.editReply(tr('val.notFound', { riotId }));
        if (e.status === 429) return interaction.editReply(tr('val.rateLimited'));
        logger.error(interaction.guild, 'valorant', `Tra "${riotId}" (${region}) lỗi:`, e);
        return interaction.editReply(tr('val.apiError', { error: e.message }));
      }
    },
  },
];

/** Reply payload: the stat card PNG (rank + 6 tiles) inside an embed that lists the matches. */
async function profileReply(tr, account, mmr, matches, region, roles) {
  const riotId = `${account.name}#${account.tag}`;
  const cur = mmr?.current;
  const ranked = cur?.tier?.id > 0;
  const sign = (n) => (n > 0 ? `+${n}` : `${n}`);
  // The player's own stats in each match
  const rows = matches
    .map((m) => ({ m, p: m.players?.find((p) => p.puuid === account.puuid) }))
    .filter((x) => x.p);
  const { tiles, lines } = matchStats(tr, rows, roles);

  const png = await renderCard({
    artUrl: account.card && `${MEDIA}/playercards/${account.card}/largeart.png`,
    rankIconUrl: ranked && `${MEDIA}/competitivetiers/${TIER_SET}/${cur.tier.id}/largeicon.png`,
    riotId,
    rank: ranked ? `${cur.tier.name} · ${cur.rr} RR (${sign(cur.last_change)})` : tr('val.unranked'),
    sub: [
      `${tr('val.peak')}: ${mmr?.peak?.tier?.id > 0 ? `${mmr.peak.tier.name} (${mmr.peak.season?.short ?? '?'})` : '—'}`,
      `${tr('val.level')}: ${account.account_level} · ${region.toUpperCase()}`,
    ].join('   ·   '),
    tiles,
    note: tr('val.cardNote', { count: rows.length }),
  });

  const embed = new EmbedBuilder()
    .setColor(Colors.Red)
    .setAuthor({
      name: riotId,
      iconURL: account.card ? `${MEDIA}/playercards/${account.card}/smallart.png` : undefined,
      url: `https://tracker.gg/valorant/profile/riot/${encodeURIComponent(riotId)}/overview`,
    })
    .addFields({ name: tr('val.recent', { count: rows.length }), value: lines.join('\n') || tr('val.noMatches') })
    .setImage('attachment://valorant.png')
    .setFooter({ text: tr('val.footer') });
  return { embeds: [embed], files: [new AttachmentBuilder(png, { name: 'valorant.png' })] };
}

function matchStats(tr, rows, roles) {
  let k = 0, d = 0, a = 0, hs = 0, shots = 0, wins = 0, dmg = 0, rounds = 0;
  const agents = {}; // agent name -> games
  const byRole = {}; // role -> { games, wins }
  const lines = rows.map(({ m, p }) => {
    const s = p.stats;
    k += s.kills; d += s.deaths; a += s.assists;
    hs += s.headshots; shots += s.headshots + s.bodyshots + s.legshots;
    const team = m.teams?.find((t) => t.team_id === p.team_id);
    const other = m.teams?.find((t) => t.team_id !== p.team_id);
    const draw = team && other && team.rounds.won === other.rounds.won;
    if (team?.won) wins++;
    if (team) {
      dmg += s.damage?.dealt ?? 0;
      rounds += team.rounds.won + team.rounds.lost;
    }
    agents[p.agent.name] = (agents[p.agent.name] ?? 0) + 1;
    const role = roles.get(p.agent.id);
    if (role) {
      byRole[role] ??= { games: 0, wins: 0 };
      byRole[role].games++;
      if (team?.won) byRole[role].wins++;
    }
    const icon = draw ? '➖' : team?.won ? '✅' : '❌';
    const score = team ? ` · ${team.rounds.won}-${team.rounds.lost}` : '';
    return `${icon} **${p.agent.name}** · ${m.metadata.map.name}${score} · \`${s.kills}/${s.deaths}/${s.assists}\``;
  });
  const [topAgent, topGames] = Object.entries(agents).sort((x, y) => y[1] - x[1])[0] ?? ['—', 0];
  const pct = (n, total) => `${total ? ((n / total) * 100).toFixed(1) : 0}%`;
  // Role breakdown, most played first (max 4 roles, fits the tile)
  const roleRows = Object.entries(byRole)
    .sort(([, x], [, y]) => y.games - x.games)
    .map(([name, r]) => ({ name, ...r }));
  const none = !rows.length;
  // Same 2x3 layout as Riot's Flashback card; KDA = "flex", role table = "grind"
  const tiles = [
    { label: tr('val.hs'), value: none ? '—' : pct(hs, shots) },
    { label: tr('val.adr'), value: rounds ? String(Math.round(dmg / rounds)) : '—' },
    { label: tr('val.topAgent'), value: none ? '—' : `${topAgent} (${topGames})` },
    { label: tr('val.winRate'), value: none ? '—' : `${pct(wins, rows.length)} (${wins}/${rows.length})` },
    { label: tr('val.kda'), value: none ? '—' : ((k + a) / Math.max(d, 1)).toFixed(2), style: 'flex' },
    { label: tr('val.roles'), value: '—', rows: roleRows, style: 'grind' },
  ];
  return { tiles, lines };
}
