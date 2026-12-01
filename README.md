# DukeTheBot — Music + Server Moderation

A Discord bot built with [discord.js](https://discord.js.org) v14 and [discord-player](https://discord-player.js.org): music playback plus **Spam Catch**, a honeypot-based anti-spam system with a timeout appeal flow. Supports multiple servers, each configured independently.

## Display language

The bot supports **Vietnamese (default)** and **English**, chosen per server with `/setup language`.

| What | Language |
|---|---|
| Everything the bot posts in Discord — replies, embeds, DMs, buttons, the honeypot warning panel, tickets, log-channel messages | The server's language (`/setup language`) |
| Slash command and option descriptions | Each user's own Discord app language (Vietnamese if their client is set to Vietnamese, otherwise English) — a Discord limitation for global commands |
| Local log files (`logs/`) | Always Vietnamese |

New servers default to Vietnamese; change the default with `DEFAULT_LANGUAGE=en` in `.env`. All strings live in `src/i18n/vi.js` and `src/i18n/en.js` — both files must contain the same keys (a warning is printed at startup if they don't).

Source code comments are in Vietnamese; this README and commit messages are in English.

## Features

**Music**
- `/play` `/skip` `/stop` `/pause` `/resume` `/queue` `/nowplaying` `/volume` `/loop` `/shuffle`
- Sources: YouTube, SoundCloud, Spotify (metadata), direct URLs
- Button controls under every "now playing" message: volume down/up, pause/resume, skip, stop

**Spam Catch** (per server, enabled with `/setup spamcatch`)
- **Honeypot channel**: any message sent there is deleted immediately and the sender is timed out. Their recent messages in other channels are purged too — compromised accounts usually blast scam links into every channel, so they hit the trap.
- **Appeal via DM**: the timed-out user receives a DM with an **Open ticket** button → fills in a short form → the bot creates a ticket channel **visible only to admins**, with buttons: **Remove timeout / Deny / Ban / Close ticket**. The user is notified of the decision by DM and the ticket channel is deleted.
- **Rate-based anti-spam** (optional): too many messages in a short window, or the same message repeated, triggers the same timeout.
- Members with the configured admin role or the *Moderate Members* permission are exempt.

> **Why appeals go through DMs:** timed-out members cannot send messages or use buttons inside the server, but they can still interact with the bot in DMs. If a user blocks DMs, the log says so and an admin can use `/untimeout` manually.

**Moderation commands:** `/timeout` `/untimeout` `/clear`

**Other:** `/invite` (invite link with the minimum required permissions), `/stats` (uptime, RAM, ping, server and music session counts), per-server log files.

## Per-server setup

Each server has its own configuration, stored in `data/guilds.json`. Members with **Manage Server** can use:

| Command | Purpose |
|---|---|
| `/setup spamcatch channel admin_role ticket_category [log_channel] [timeout_minutes]` | Enable Spam Catch and post the warning panel in the honeypot channel. Validates the bot's permissions and role position first. |
| `/setup antispam enabled [max_messages] [interval_seconds] [duplicate_limit]` | Toggle / tune rate-based anti-spam |
| `/setup language lang` | Set the bot's display language for this server (Tiếng Việt / English) |
| `/setup view` | Show the current configuration |
| `/setup disable` | Disable Spam Catch and remove the warning panel |

Servers without `/setup spamcatch` only get music and moderation commands; nobody is timed out automatically.

## Installation

1. In the [Discord Developer Portal](https://discord.com/developers/applications), create an application → **Bot** tab:
   - Copy the **token**
   - Enable **Message Content Intent**
2. Configure and start:
   ```powershell
   copy .env.example .env   # fill in DISCORD_TOKEN and CLIENT_ID
   npm install
   npm run deploy           # register slash commands globally (re-run after changing command definitions)
   npm start
   ```
   On Windows, if PowerShell blocks `npm`, use `npm.cmd` instead.
3. Invite the bot with `/invite` (or the OAuth2 URL Generator: scopes `bot` + `applications.commands`; permissions View Channels, Send Messages, Embed Links, Read Message History, Manage Messages, Pin Messages, Manage Channels, Moderate Members, Ban Members, Connect, Speak).
4. **Important:** in *Server Settings → Roles*, drag the bot's role **above** regular member roles (but below admin roles). Discord does not let a bot time out anyone whose highest role is at or above its own — even with Administrator.
5. In the server, create a honeypot channel (e.g. `#spam-catch`), a `Tickets` category hidden from @everyone, and optionally an admin-only log channel. Then run `/setup spamcatch`.

### Development

`npm run deploy -- --guild` registers commands only to `GUILD_ID` from `.env`, which updates instantly (global commands can take a few minutes to appear).

### Running 24/7

`ecosystem.config.js` is a [PM2](https://pm2.keymetrics.io) config:
```bash
npm install --omit=dev
pm2 start ecosystem.config.js
pm2 save && pm2 startup
```
Run `npm install` on the server itself — native dependencies (ffmpeg, Opus, DAVE encryption) are platform-specific, so never copy `node_modules` between Windows and Linux.

## Data & logs

| Path | Contents | Committed? |
|---|---|---|
| `.env` | Bot token, defaults for new servers | No |
| `data/guilds.json` | Spam Catch config for every server | No |
| `logs/<guildId>/YYYY-MM-DD.log` | Per-server activity log (`_server.txt` holds the server name); deleted after `LOG_RETENTION_DAYS` (default 30) | No |

## Notes

- The violation details shown in a ticket are kept in memory; after a restart, tickets still work but the reason shows as unknown.
- `@snazzah/davey` must stay on `0.1.x` — newer versions break Discord's DAVE voice encryption and the bot plays silence.
- YouTube frequently changes its anti-bot measures, and often blocks datacenter/VPS IPs. If YouTube links fail, try `npm update discord-player-youtubei`; SoundCloud keeps working as a fallback.
