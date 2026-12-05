# DukeTheBot

A Discord bot built with [discord.js](https://discord.js.org) v14 and [discord-player](https://discord-player.js.org). It plays music and runs Spam Catch, a honeypot anti-spam system with a timeout appeal flow. One bot instance can serve many servers, and each server has its own configuration.

## Display language

The bot speaks Vietnamese (the default) or English. Each server picks one with `/setup language`.

| What | Language |
|---|---|
| Everything the bot posts in Discord: replies, embeds, DMs, buttons, the honeypot warning panel, tickets, log-channel messages | The server's language (`/setup language`) |
| Slash command and option descriptions | The user's own Discord app language: Vietnamese if their client is set to Vietnamese, English otherwise. Discord doesn't allow per-server descriptions for global commands. |
| Local log files (`logs/`) | Always Vietnamese |

New servers start in Vietnamese. Set `DEFAULT_LANGUAGE=en` in `.env` to change that. All strings live in `src/i18n/vi.js` and `src/i18n/en.js`, and both files must have the same keys; the bot prints a warning at startup if they don't.

Code comments, this README and the commit messages are in English (some older comments are still Vietnamese).

## Features

### Music

Commands: `/play` `/skip` `/stop` `/pause` `/resume` `/queue` `/nowplaying` `/volume` `/loop` `/shuffle` `/clearqueue`

The bot plays from YouTube, SoundCloud, Spotify (metadata only, the audio comes from another source) and direct URLs. Every "now playing" message has buttons for volume down/up, pause/resume, skip and stop.

### Spam Catch

Spam Catch is off until someone runs `/setup spamcatch` in that server.

Anything posted in the honeypot channel is deleted at once and the sender is timed out. The bot also purges that user's recent messages in other channels. Compromised accounts tend to post scam links in every channel, so they walk into the trap.

The timed-out user gets a DM with an "Open ticket" button. They fill in a short form, and the bot creates a ticket channel only admins can see, with buttons to remove the timeout, deny, ban, or close the ticket. The bot tells the user the decision by DM and deletes the ticket channel.

Appeals go through DMs because a timed-out member can't send messages or press buttons inside the server, but can still talk to the bot in DMs. If the user has DMs blocked, the log says so and an admin can run `/untimeout` by hand.

There is also an optional rate-based anti-spam: too many messages in a short window, or the same message repeated, gets the same timeout. Members with the configured admin role or the Moderate Members permission are exempt from both.

### Valorant lookup

`/valorant riotid:Name#Tag [region]` replies with a generated stat card image: the player's card art, current and peak rank, account level, and a stat grid from their last 10 ranked matches (headshot %, average damage per round, most played agent, match win %, KDA, and a per-role table with wins/games and win rate). Below the card is the match list (agent, map, score, K/D/A). Region defaults to the account's own region.

Data comes from the unofficial [HenrikDev API](https://docs.henrikdev.xyz), because Riot's official Valorant API requires an approved production key and player opt-in. Put a free HenrikDev key in `VALORANT_API_KEY` in `.env`; without it the command replies that it isn't configured.

### Giveaways

Members with Manage Server can run several giveaways at the same time, in any channels.

| Command | Purpose |
|---|---|
| `/giveaway start prize minutes [winners]` | Post a giveaway (up to 14 days, up to 20 winners). Members press 🎉 to join and press it again to leave. The embed and the button show the entrant count live, and the end time counts down in each user's Discord client. |
| `/giveaway roll giveaway` | Draw a running giveaway right now. The option suggests this server's running giveaways by prize name. |
| `/giveaway voice [channel] [winners] [seconds]` | Quick draw among everyone in a voice channel (default: the one you are in; bots excluded). After a short countdown (5 s by default, up to 60) the bot posts a wheel-of-names GIF that spins, slows down and stops on the winner, then announces and pings the winner(s). No join button: whoever is in the channel when the countdown ends takes part. |
| `/giveaway history` | The 10 most recent draws in this server (both kinds): time, prize or voice channel, entrant count and winners. Only visible to you. |

When a giveaway ends, the message spins for 3 seconds, then names the winners and pings them in a reply. Winners are drawn with Node's cryptographic random generator (`crypto.randomInt`) and a Fisher-Yates shuffle, so every entrant has exactly the same chance and nobody wins twice. Running giveaways are saved in `data/giveaways.json` and survive a restart; one that ended while the bot was offline is drawn as soon as it comes back.

### Member lists

Both commands need Manage Server and their replies are only visible to you.

| Command | Lists |
|---|---|
| `/members role role:@role` | Everyone who has that role |
| `/members voice [channel]` | Everyone currently in a voice or stage channel; defaults to the one you are in |
 The **📋 Copy list** button returns the list as plain text, one member per line (`Display name (username)` for a role; for a voice channel just the server nickname, or their name if they have none), in a code block or as `members.txt` when it is long. Discord doesn't let bots write to your clipboard, so copy it from there. `/members role` needs **Server Members Intent** turned on in the Developer Portal (see Installation); `/members voice` works without it.

### Repost Facebook / Instagram videos

`/repost facebook url:<link>` and `/repost instagram url:<link>` download the video from a public post or reel and upload it to the channel, so it plays right in Discord, with the original link underneath. Downloading uses [yt-dlp](https://github.com/yt-dlp/yt-dlp), which `npm install` fetches through `youtube-dl-exec`. The video is streamed into memory and uploaded; nothing is saved on the bot's disk. Reposts are handled one at a time (each download briefly uses about 85 MB of RAM), so simultaneous requests wait their turn. Only posts whose video comes as a single mp4 file are supported. Videos must fit the server's upload limit (10 MB, or 50/100 MB on boost level 2/3); bigger ones are refused. Private posts and posts that need a login can't be fetched.

### Background removal → emoji / sticker

`/removebg image:<file> [outline]`, or right-click a message with an image → **Apps → Remove background**, cuts the subject out of the image, trims it, centres it in a 320×320 transparent PNG and adds a 6 px white sticker-style outline (`outline:false` turns it off). The reply has **Add as emoji** and **Add as sticker** buttons; members with the Create Expressions or Manage Expressions permission can press one, type a name, and the bot adds it to the server (emoji scaled to 128×128). The bot itself needs Create Expressions and Manage Expressions for this.

Images can be up to 10 MB with sides up to 8000 px. The cut-out runs locally with the [IS-Net](https://github.com/xuebinqin/DIS) model through `onnxruntime-node`: free, no API key, images never leave the machine and are not saved to disk. The model (~176 MB) is downloaded to `models/` the first time the command is used. Each image is processed in a short-lived child process (about 2 seconds and 0.7 GB of RAM at peak, nothing while idle), one image at a time.

### Other commands

`/timeout`, `/untimeout` and `/clear` are moderation commands. `/clear` also removes messages older than 14 days, but Discord only allows deleting those one at a time, so it is slower. `/invite` gives an invite link with the minimum permissions the bot needs, `/stats` shows uptime, RAM, ping, and server and music session counts, `/avatar user:@member` posts that member's avatar at full size (their server avatar if they have one), `/cat` and `/dog` post a random cat or dog picture from [TheCatAPI](https://thecatapi.com) or [TheDogAPI](https://thedogapi.com) (no API key needed), `/game` posts Play buttons for the browser games [Minigame Arena](https://minigame-arena.onrender.com) and [Cyber Liquid Tubes](https://cyber-liquid-tubes.onrender.com) (marked as a draft), and `/help` lists every command. Each server also gets its own log files.

## Per-server setup

Each server's configuration is stored in `data/guilds.json`. Members with Manage Server can use:

| Command | Purpose |
|---|---|
| `/setup spamcatch channel admin_role ticket_category [log_channel] [timeout_minutes]` | Turn on Spam Catch and post the warning panel in the honeypot channel. It checks the bot's permissions and role position first. |
| `/setup antispam enabled [max_messages] [interval_seconds] [duplicate_limit]` | Turn rate-based anti-spam on or off and tune it |
| `/setup language lang` | Set the bot's display language for this server (Tiếng Việt / English) |
| `/setup view` | Show the current configuration |
| `/setup disable` | Turn off Spam Catch and remove the warning panel |

A server that never runs `/setup spamcatch` still gets music and the moderation commands, but nobody is timed out automatically.

## Installation

1. In the [Discord Developer Portal](https://discord.com/developers/applications), create an application and open its Bot tab. Copy the token and, under Privileged Gateway Intents, turn on Message Content Intent and Server Members Intent (the second one is only needed for `/members role`).
2. Configure and start:
   ```powershell
   copy .env.example .env   # fill in DISCORD_TOKEN and CLIENT_ID
   npm install
   npm run deploy           # register slash commands globally (re-run after changing command definitions)
   npm start
   ```
   On Windows, if PowerShell blocks `npm`, use `npm.cmd`.
3. Invite the bot with `/invite`, or build the URL in the OAuth2 URL Generator with scopes `bot` and `applications.commands` and these permissions: View Channels, Send Messages, Embed Links, Attach Files, Create Expressions, Manage Expressions, Read Message History, Manage Messages, Pin Messages, Manage Channels, Moderate Members, Ban Members, Connect, Speak.
4. In Server Settings, open Roles and drag the bot's role above regular member roles but below admin roles. Discord won't let a bot time out anyone whose highest role is at or above the bot's own, even if the bot has Administrator. Skipping this step is the usual reason timeouts fail.
5. Create a honeypot channel (for example `#spam-catch`), a `Tickets` category hidden from @everyone, and, if you want one, an admin-only log channel. Then run `/setup spamcatch`.

### Development

`npm run deploy -- --guild` registers commands only to the `GUILD_ID` in `.env`. Those show up instantly, while global commands can take a few minutes.

### Running 24/7

`ecosystem.config.js` is a [PM2](https://pm2.keymetrics.io) config:
```bash
npm install --omit=dev
pm2 start ecosystem.config.js
pm2 save && pm2 startup
```
Run `npm install` on the server itself. The native dependencies (ffmpeg, Opus, DAVE encryption) are built per platform, so don't copy `node_modules` between Windows and Linux.

## Website (GitHub Pages)

The website in `site/` has a landing page, a searchable command list, Terms of Service (`legal.html`) and a Privacy Policy (`privacy.html`), in English and Vietnamese. `.github/workflows/pages.yml` deploys it to GitHub Pages whenever something in `site/` is pushed to `main`.

1. Put your bot's Application ID in `clientId` in `site/config.js` so the Invite buttons point to your bot. It is public, unlike the token.
2. In the GitHub repository, set **Settings → Pages → Source** to **GitHub Actions**.

All page text lives in `site/assets/i18n.js`, including the command list (`DUKE_COMMANDS`). When you add or change a command, update that list too, and update `privacy.html`'s text if the bot starts reading, storing or sending new data.

## Data and logs

| Path | Contents | Committed? |
|---|---|---|
| `.env` | Bot token, defaults for new servers | No |
| `data/guilds.json` | Spam Catch config for every server | No |
| `data/giveaways.json` | Running giveaways and their entrants (removed once drawn) | No |
| `data/giveaway-history.json` | Finished draws: time, server, channel, prize, host, entrant IDs, winners (ID + name). Entries older than `GIVEAWAY_HISTORY_DAYS` days (30 by default) are deleted automatically (at startup and once a day). | No |
| `logs/<guildId>/YYYY-MM-DD.log` | Per-server activity log (`_server.txt` holds the server name). Deleted after `LOG_RETENTION_DAYS` days, 30 by default. | No |

## Notes

- The violation details shown in a ticket are kept in memory. After a restart, tickets still work but the reason shows as unknown.
- `@snazzah/davey` must stay on `0.1.x`. Newer versions break Discord's DAVE voice encryption and the bot plays silence.
- YouTube changes its anti-bot measures often and frequently blocks datacenter and VPS IPs. If YouTube links fail, try `npm update discord-player-youtubei`; SoundCloud still works as a fallback.
- Facebook and Instagram also change often. If `/repost` starts failing on public posts, update yt-dlp: `node_modules\youtube-dl-exec\bin\yt-dlp.exe -U` (or `npm update youtube-dl-exec`).

## License

MIT, see [LICENSE](LICENSE).
