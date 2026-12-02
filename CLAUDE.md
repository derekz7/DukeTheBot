# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

**Keep this file current**: after adding or changing a feature, update the relevant section here (where it lives, how it's routed, non-obvious gotchas, decisions/dead ends) so the next session doesn't need to re-read the code. Keep entries short.

DukeTheBot is a Discord bot (Node.js, CommonJS, discord.js v14) with music playback (discord-player), a `/valorant` lookup, and "Spam Catch" moderation (honeypot channel → auto-timeout → DM appeal → admin-only ticket channel). The owner communicates in Vietnamese. **Code comments and commit messages must be in English** (owner's rule; older comments are still Vietnamese, translate them when you touch them). Local log messages stay Vietnamese.

**i18n (vi/en only)**: never hardcode user-facing text. Every string the bot shows in Discord comes from `src/i18n/vi.js` + `src/i18n/en.js` (same keys in both — startup warns on mismatch). Use `const tr = forGuild(guild)` then `tr('key', params)`; the language is per guild (`guildConfig.language`, set via `/setup language`). In DM flows there is no `interaction.guild`, so pass the guildId from the customId to `forGuild`. Slash command descriptions use `describe(builder, 'cmd.x')` / `choice(key, value)` (base English + `vi` localization, shown by the user's client locale — not per guild). Durations go through `formatDuration(tr.lang, minutes)`. `logger.*` file logs are intentionally Vietnamese and not translated.

## Commands

On this Windows machine PowerShell blocks `npm.ps1`, so use `npm.cmd` (or run from cmd).

```powershell
npm.cmd start                  # run the bot (node src/index.js)
npm.cmd run deploy             # register slash commands GLOBALLY + clear GUILD_ID's guild-scoped copies (avoids duplicates)
npm.cmd run deploy -- --guild  # register only to GUILD_ID (instant; for development)
```

Re-run deploy whenever a command's `SlashCommandBuilder` definition changes (name/options/permissions); code-only changes just need a restart. There are no tests, linter, or build step. Quick sanity check after edits: `node -e "require('./src/commands'); require('./src/moderation/tickets')"`.

**Production runs as a Windows service `DukeTheBot` (NSSM, LocalSystem)**, not PM2 (`ecosystem.config.js` exists but is unused). Restarting needs an elevated shell, which Claude's shell is not: ask the user to run `Restart-Service DukeTheBot` as Administrator. Don't kill the node process directly.

Only one bot instance may run at a time — two instances both handle every event (double timeouts, duplicate tickets, interaction-already-acknowledged errors). Stop the user's running bot before starting a test instance, or warn them.

## Architecture

**Routing (`src/index.js`)**: slash commands → `client.commands` (built from arrays exported by each `src/commands/*.js`, aggregated in `src/commands/index.js` — new command files must be added there). Components are routed by `customId` prefix:
- `music:*` (buttons **and** string select menus) → `src/music/controls.js#handleControl`: now-playing panel (`voldown|volup|pause|skip|stop`), `/queue` paging `music:queue:<page>` (no same-voice check, read-only), and the jump menu `music:jump:<page>` (value = `track.id`, not position; uses `queue.node.jump(track)` which removes the track and plays it now, rest of the queue untouched). `queuePage(queue, tr, page)` renders `/queue` (10 per page) for both the command and the buttons.
- `appeal:open:<guildId>` / `appeal:modal:<guildId>` → ticket appeal flow; guildId is embedded because these fire from **DMs** where `interaction.guild` is null
- `ticket:<untimeout|deny|ban|close>:<userId>` → admin actions inside a ticket channel

**Per-guild config (`src/guildConfig.js`)**: Spam Catch settings live in `data/guilds.json` keyed by guild ID, set via `/setup` (`src/commands/setup.js`). `get(guildId)` merges saved values over defaults from `.env` (`src/config.js`). A guild with `enabled: false` gets no moderation at all (music still works). File is read once at startup and written atomically on every `update()` — hand-edits require the bot to be stopped. Legacy `.env` keys (`HONEYPOT_CHANNEL_ID`, etc.) are only a one-time migration seed for `GUILD_ID`.

**Spam Catch flow**: `moderation/antispam.js` (every message) → honeypot channel message is deleted immediately → `moderation/punish.js#punishSpammer` (timeout, purge the user's cached recent messages across channels, DM with `appeal:open` button, log) → user submits modal → `moderation/tickets.js` creates an admin-only text channel in the ticket category. Tickets are stateless: the owning user is identified by channel `topic` = `appeal-user:<userId>`. The violation reason shown in tickets is an in-memory Map (lost on restart, by design). `moderation/panel.js` keeps one warning embed per honeypot channel, found via stored `panelMessageId` or footer marker `honeypot-panel`; it is edited (not re-sent) on startup/setup. Nothing else is posted into the honeypot channel.

**Music search (`src/music/player.js#searchTracks`)**: `player.search` first; empty text searches fall back to Spotify then SoundCloud; empty URLs go to `youtubeList`, which covers what `discord-player-youtubei` returns 0 tracks for: `youtube.com/playlist?list=` (its URL regex only accepts `watch?v=`/`youtu.be`, so we call `ext.handle(..., {type: YOUTUBE_PLAYLIST})` directly) and Mix/Radio `list=RD...` (it drops `PlaylistPanelVideo` nodes, so we read `innertube.getInfo(watchEndpoint)` ourselves and build `Track`s; YouTube returns ~25 Mix tracks, no auto-continue). Falls back to the single video. Uses `youtubei.js` (transitive dep of discord-player-youtubei, not in package.json). `/clearqueue` = `queue.tracks.clear()` (keeps current track); `/clear` is the moderation message purge.

**Valorant (`src/commands/valorant.js`)**: `/valorant riotid:Name#Tag [region]` via the unofficial HenrikDev API (`https://api.henrikdev.xyz/valorant`, header `Authorization: VALORANT_API_KEY`; Riot's official API needs a production key + RSO opt-in, so it's not usable). Calls `/v2/account/{name}/{tag}` → region defaults to `account.region` (wrong region makes `/v4/matches` return 500) → parallel `/v3/mmr/{region}/pc/...` and `/v4/matches/{region}/pc/...?mode=competitive&size=5`; those two degrade to empty on error except 429. Images from `media.valorant-api.com` (rank icons tier set `03621f52-342b-cf4e-4f86-9350a49c6d04`, `playercards/{card}/smallart.png`). Free key rate limit is low (~10 lookups hit 429); no caching. 404 code 24 = account hasn't played recently (API limitation). Full schema: `https://api.henrikdev.xyz/openapi.json`.

**`/extension` (`src/commands/extension.js`)**: static embed (public, not ephemeral) for the owner's Chrome extension DF Auto Redeem (repo `derekz7/AutoRedeemGiftCode`). Download button uses `releases/latest/download/df-auto-redeem.zip`, so new releases need no bot change; only edit `ext.body` if the install steps change.

**Where Winds Meet: no lookup feature, by decision.** No public API exists. The official Data Tool (`wherewindsmeetgame.com/m/2025h5sjgj/`) requires the player to log in with NetEase SDK; its private API at `s2.easebar.com` (`/login/roleList`, `/role/roleInfo`, `/rank`) needs that session's `access_token` and has no lookup-by-UID. Don't probe or reuse it. Offered alternatives (not built yet): self-reported `/wwm set` / `/wwm profile`, or a link button to the official tool.

**Logging (`src/logger.js`)**: `logger.info|warn|error(guildOrIdOrNull, tag, ...args)` writes to console and `logs/<guildId>/YYYY-MM-DD.log` (`logs/_global/` when null). Use it instead of `console.*`. **Log only what matters** (owner's rule, to save disk): moderation actions (honeypot, punish, tickets, `/setup`), admin commands (index.js logs a slash command only if it has `default_member_permissions`), bot join/leave/login, and all warn/error. Don't add `info` logs for routine events (music playing, searches, lookups, startup per-guild noise). `cleanup()` deletes `.log` files older than `LOG_RETENTION_DAYS` (30) in each guild folder **and** in `logs/` itself, where NSSM writes rotated `service-*.log` (stdout duplicates every log line there). Discord-side audit messages go through `utils.sendLog(guild, payload)` to the guild's configured log channel.

## Discord gotchas learned the hard way

- **Member cache is stale for timeouts**: the bot has no `GuildMembers` intent, so after `member.timeout()` the cached member is not updated. Any check of `isCommunicationDisabled()` on a member you didn't just receive in an event payload must use `guild.members.fetch({ user, force: true })`.
- **Timed-out users cannot interact inside the guild** (buttons/modals there fail). The appeal entry point must stay in DMs; don't add appeal buttons to guild messages.
- **Role hierarchy**: `member.moderatable` is false if any of the member's roles is at/above the bot's highest role, even with Administrator. `/setup spamcatch` warns about this; it is the usual cause of "Không thể timeout".
- **Voice/DAVE**: Discord requires DAVE E2EE. `@snazzah/davey` must stay on `~0.1.x` (0.2.x is incompatible with `discord-voip` and produces silent audio). discord-player's voice layer is its own fork `discord-voip`, not `@discordjs/voice`.
- **YouTube**: `discord-player-youtubei` v3 exports `YoutubeExtractor` (renamed from `YoutubeiExtractor`) and needs `simple-ytdl-core` installed. Never set `disableFilterer: true` — it skips the whole DSP chain including the volume transformer (volume reads 100 forever, `setVolume` is a no-op). Instead `/play` passes `onAfterCreateStream: keepOnlyVolume` (`src/music/player.js`), which disables every DSP stage except volume; the library otherwise auto-creates reverb/compressor/etc. and the default reverb audibly changes the sound. Volume is capped at 100. Extractor priority: YouTube (3) > Spotify (2) > SoundCloud (1) — equal priorities make SoundCloud win text searches.
- Required privileged intent: **Message Content** (enabled in the Developer Portal).

## Data hygiene

`.env` (token), `data/` (server IDs/config), and `logs/` (usernames, message content) are gitignored and must never be committed. The repo is public on GitHub; commits use the GitHub noreply email set in the repo-local git config. **Write commit messages in English**. Line endings are LF (`.gitattributes`). On this machine git is at `C:\Program Files\Git\cmd\git.exe` and may not be on PATH in Claude's shell.
