const { spawn } = require('node:child_process');
const { AttachmentBuilder, SlashCommandBuilder } = require('discord.js');
// youtube-dl-exec only supplies the yt-dlp binary; its runner reads stdout as text, which breaks binary video
const YTDLP = require('youtube-dl-exec').constants.YOUTUBE_DL_PATH;
const { forGuild, describe } = require('../i18n');
const logger = require('../logger');

// Hosts accepted per subcommand (also matches subdomains like m. / www.)
const HOSTS = {
  facebook: ['facebook.com', 'fb.watch', 'fb.com'],
  instagram: ['instagram.com'],
};
// Bot upload limit by server boost tier (MB): none/1 = 10, 2 = 50, 3 = 100
const LIMIT_MB = [10, 10, 50, 100];

function validUrl(raw, platform) {
  try {
    const u = new URL(raw);
    const host = u.hostname.toLowerCase();
    return /^https?:$/.test(u.protocol) && HOSTS[platform].some((h) => host === h || host.endsWith(`.${h}`)) ? u.href : null;
  } catch {
    return null;
  }
}

function errorKey(stderr = '') {
  if (/requested format|no video|unsupported url|no media/i.test(stderr)) return 'repost.noVideo';
  if (/login|log in|cookies|private|checkpoint|not available/i.test(stderr)) return 'repost.private';
  return 'repost.failed';
}

/**
 * Stream the video from yt-dlp's stdout into memory: nothing is written to disk.
 * Only single-file mp4 formats (video+audio in one file), since merging separate streams needs temp files.
 * Rejects with { tooLarge } once the stream passes `limit` bytes, or with { stderr } when yt-dlp fails.
 */
function download(url, limit) {
  return new Promise((resolve, reject) => {
    const proc = spawn(YTDLP, [
      '--no-playlist', '--no-warnings', '--no-cache-dir', '--max-filesize', String(limit),
      '-f', `b[ext=mp4][filesize<?${limit}]/b[ext=mp4]`,
      '-o', '-', '--', url,
    ], { timeout: 120_000, windowsHide: true });
    const chunks = [];
    let size = 0;
    let stderr = '';
    let tooLarge = false;
    proc.stdout.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        tooLarge = true;
        proc.stdout.destroy(); // not kill(): a killed yt-dlp.exe leaves its unpacked runtime (_MEI*) in %TEMP%
      } else chunks.push(c);
    });
    proc.stderr.on('data', (c) => { stderr += c; });
    proc.on('error', (e) => reject(Object.assign(e, { stderr })));
    proc.on('close', (code) => {
      // --max-filesize aborts with exit code 0 and no output when the size is known up front
      if (tooLarge || /max-filesize/i.test(stderr)) reject(Object.assign(new Error('too large'), { tooLarge: true }));
      else if (code === 0) resolve(Buffer.concat(chunks));
      else reject(Object.assign(new Error(`yt-dlp exited ${code}`), { stderr }));
    });
  });
}

// One download at a time: each yt-dlp run costs ~85 MB RAM, so concurrent reposts queue instead of stacking up
let lastDownload = Promise.resolve();
function queued(fn) {
  const run = lastDownload.then(fn);
  lastDownload = run.catch(() => {});
  return run;
}

const urlOption = (o) =>describe(o.setName('url'), 'cmd.repost.url').setRequired(true);

module.exports = [
  {
    data: describe(new SlashCommandBuilder().setName('repost'), 'cmd.repost')
      .addSubcommand((sc) => describe(sc.setName('facebook'), 'cmd.repost.facebook').addStringOption(urlOption))
      .addSubcommand((sc) => describe(sc.setName('instagram'), 'cmd.repost.instagram').addStringOption(urlOption)),
    async execute(interaction) {
      const tr = forGuild(interaction.guild);
      const platform = interaction.options.getSubcommand();
      const url = validUrl(interaction.options.getString('url', true).trim(), platform);
      if (!url) return interaction.reply({ content: tr('repost.badUrl', { platform }), ephemeral: true });

      await interaction.deferReply();
      const limitMb = LIMIT_MB[interaction.guild?.premiumTier ?? 0] ?? 10;
      try {
        const video = await queued(() => download(url, limitMb * 1024 * 1024));
        if (!video.length) return interaction.editReply(tr('repost.noVideo'));
        return await interaction.editReply({
          content: tr('repost.caption', { url }),
          files: [new AttachmentBuilder(video, { name: `${platform}.mp4` })],
        });
      } catch (e) {
        if (e.tooLarge) return interaction.editReply(tr('repost.tooLarge', { limit: limitMb }));
        logger.warn(interaction.guild, 'repost', `${url}: ${e.stderr?.match(/ERROR:.*/)?.[0] ?? e.message}`);
        return interaction.editReply(tr(errorKey(e.stderr)));
      }
    },
  },
];
