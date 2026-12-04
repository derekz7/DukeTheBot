// npm run guilds -> print the servers the bot is in (owner-only, runs locally).
// REST only, no gateway login: a second login would make every event run twice alongside the service.
const { REST, Routes } = require('discord.js');
const config = require('./config');

if (!config.token) {
  console.error('Thiếu DISCORD_TOKEN trong .env');
  process.exit(1);
}

(async () => {
  const rest = new REST().setToken(config.token);
  const guilds = [];
  // 200 per page, paged by the last guild id
  for (let after = '0'; ;) {
    const page = await rest.get(Routes.userGuilds(), { query: new URLSearchParams({ limit: '200', after, with_counts: 'true' }) });
    guilds.push(...page);
    if (page.length < 200) break;
    after = page.at(-1).id;
  }
  guilds.sort((a, b) => (b.approximate_member_count ?? 0) - (a.approximate_member_count ?? 0));
  console.table(guilds.map((g) => ({ name: g.name, id: g.id, members: g.approximate_member_count ?? '?' })));
  console.log(`Tổng: ${guilds.length} server`);
})().catch((e) => {
  console.error('Lỗi:', e.message);
  process.exit(1);
});
