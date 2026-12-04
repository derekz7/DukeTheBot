# Remove Background → Emoji/Sticker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `/removebg` and a message context menu cut the subject out of an image, add a 6 px white outline, and reply with a 320×320 PNG plus buttons that add it to the server as an emoji or sticker.

**Architecture:** A child-process worker (`src/bgremove/worker.js`) runs IS-Net via `onnxruntime-node`, reading the image on stdin and writing the PNG on stdout, then exits so idle RAM is zero. `src/bgremove/index.js` queues calls one at a time and downloads the model on first use. `src/commands/removebg.js` holds the slash command, context menu, buttons and modals.

**Tech Stack:** Node.js CommonJS, discord.js v14, onnxruntime-node, @napi-rs/canvas (already installed), node:test (built in).

**Spec:** `docs/superpowers/specs/2026-12-05-remove-background-design.md`

## Global Constraints

- Code comments and commit messages in English; no Co-Authored-By lines. Never commit CLAUDE.md, `.env`, `data/`, `logs/`, `models/`.
- Every user-facing string goes through `src/i18n/vi.js` + `src/i18n/en.js` (same keys). `logger.*` messages stay Vietnamese.
- No user image is written to disk. Only the model file lives on disk (`models/isnet-general-use.onnx`, gitignored).
- Model: `https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx`, input fixed at 1×3×1024×1024, mean 0.5 / std 1.0 per channel after dividing by the image's max channel value, output[0] min-max normalised.
- Session options: `graphOptimizationLevel: 'all', enableCpuMemArena: false, enableMemPattern: false`.
- Mask hardening: `alpha = clamp((v - 0.1) / 0.3, 0, 1)`.
- Output: subject trimmed (alpha > 20), fitted into a 320×320 canvas; with outline the subject box is `320 - 2*6 - 2` = 306 px and a white silhouette is drawn at 32 offsets on a 6 px circle under it.
- Emoji: 128×128 scaled from the sticker PNG, must be ≤ 256 KB. Sticker: 320×320 PNG ≤ 512 KB.
- Input: png/jpg/webp/gif (first frame), ≤ 10 MB. Worker timeout 60 s. One worker at a time.
- Buttons need the member to have `ManageGuildExpressions`; the bot needs it too (add to `/invite`).
- README (public, English) and CLAUDE.md updated in the same change.

## Review Focus

- Attachment that is not an image (pdf, mp4) or over 10 MB → ephemeral "send an image" error, no worker run.
- Image where the model finds nothing (blank/solid colour) → "couldn't find a subject" instead of an empty sticker.
- Sticker PNG over 512 KB (very detailed photo) → re-encode smaller (scale down) before upload, never a raw Discord error.
- Button pressed long after the reply, or on a reply whose attachment is gone → ephemeral error, no crash.
- Two users running `/removebg` at once → second waits for the first (queue), both get their own result.

---

### Task 1: Background-removal engine

**Files:**
- Create: `src/bgremove/worker.js`, `src/bgremove/index.js`
- Create: `test/bgremove.test.js`
- Modify: `.gitignore` (add `models/`), `package.json` (dependency `onnxruntime-node`, script `"test": "node --test test/"`)

**Interfaces:**
- Produces: `removeBackground(input: Buffer, { outline = true } = {}) → Promise<Buffer>` (320×320 PNG). Rejects with `Error` whose `.code` is `'NO_SUBJECT'`, `'BAD_IMAGE'` or `'FAILED'`.
- Produces: `toEmoji(png: Buffer) → Promise<Buffer>` (128×128 PNG ≤ 256 KB) and `toSticker(png: Buffer) → Promise<Buffer>` (≤ 512 KB; scales down by 0.9 steps until it fits).
- Worker protocol: `node worker.js <modelPath> <outline 0|1>`; image on stdin, PNG on stdout, exit 0; on failure exit 2 = no subject, 3 = bad image, 1 = other, message on stderr.

- [ ] **Step 1: Write the failing tests** in `test/bgremove.test.js` with `node:test` + `assert`:
  - `cuts out a subject`: draw a red filled circle (r=120) on a white 600×400 canvas, `removeBackground(png)` → result decodes to 320×320; pixel (2,2) alpha === 0; centre pixel alpha === 255.
  - `adds a white outline`: same input with `{ outline: true }` → there is a pixel just outside the red area with r,g,b ≥ 240 and alpha ≥ 200; with `{ outline: false }` no such pixel exists outside the red area.
  - `rejects a blank image`: solid white 400×400 → rejects with `code === 'NO_SUBJECT'`.
  - `rejects non-images`: `Buffer.from('not an image')` → rejects with `code === 'BAD_IMAGE'`.
  - `queues calls`: start two `removeBackground` calls together → both resolve with 320×320 PNGs.
  - `emoji/sticker sizes`: `toEmoji` → 128×128 and ≤ 256 KB; `toSticker` → ≤ 512 KB.

- [ ] **Step 2: Run tests to verify they fail**
  Run: `npm.cmd test`
  Expected: FAIL, `Cannot find module '../src/bgremove'`.

- [ ] **Step 3: Implement `worker.js`** following Global Constraints (preprocess, session, hardened mask, trim, fit, outline). Exit 2 when no pixel has alpha > 20 after hardening, exit 3 when `loadImage` throws.

- [ ] **Step 4: Implement `index.js`**: `ensureModel()` downloads to `models/isnet-general-use.onnx` via a `.part` file renamed on success (logger.warn on start, once); `removeBackground` spawns `process.execPath worker.js` with `windowsHide: true, timeout: 60_000`, pipes the buffer to stdin, collects stdout Buffers, maps exit codes to `.code`; calls are serialised with the same promise-chain `queued()` pattern as `src/commands/repost.js`. `toEmoji`/`toSticker` use `@napi-rs/canvas` in-process (small images).

- [ ] **Step 5: Run tests to verify they pass**
  Run: `npm.cmd test`
  Expected: all 6 pass (first run downloads the model, ~176 MB).

- [ ] **Step 6: Commit**
  `git add src/bgremove test .gitignore package.json package-lock.json` → `Add local background-removal engine (IS-Net in a child process)`

### Task 2: `/removebg`, context menu, emoji/sticker buttons

**Files:**
- Create: `src/commands/removebg.js`
- Modify: `src/commands/index.js` (require it), `src/index.js` (route `isMessageContextMenuCommand()` like chat commands; route `removebg:` buttons and modals before the tickets fallback), `src/commands/invite.js` (add `P.ManageGuildExpressions`), `src/i18n/vi.js`, `src/i18n/en.js`, `README.md`, `CLAUDE.md`

**Interfaces:**
- Consumes: `removeBackground`, `toEmoji`, `toSticker` from `src/bgremove`.
- Produces: exports `[slashCommand, contextMenuCommand]`; `handleComponent(interaction)` for `removebg:*`.
- customIds: buttons `removebg:emoji`, `removebg:sticker`; modals `removebg:emojiModal:<messageId>`, `removebg:stickerModal:<messageId>`; modal text input id `name`.
- Slash: `/removebg image:<attachment, required> [outline:<boolean, default true>]`. Context menu: `ContextMenuCommandBuilder` type Message, name `Remove background`, `vi` localisation `Tách nền`.

- [ ] **Step 1: Implement the command file**: validate attachment (contentType starts with `image/`, size ≤ 10 MB; context menu takes the first image attachment, else the first embed image), `deferReply()` (public), fetch the bytes, `removeBackground`, reply with `removebg.png` + an action row of the two buttons. Map `.code` to i18n keys `removebg.noSubject`, `removebg.badImage`, `removebg.failed`.

- [ ] **Step 2: Implement `handleComponent`**: button → check `interaction.memberPermissions.has(ManageGuildExpressions)` else ephemeral `removebg.noPermission`; show modal with `name` input (emoji: 2–32, sticker: 2–30). Modal submit → `deferReply({ ephemeral: true })`, fetch the source message by id from the modal customId, take its attachment, `toEmoji`/`toSticker`, then `guild.emojis.create({ attachment, name })` / `guild.stickers.create({ file, name, tags: '🙂' })`. Emoji names: replace invalid chars with `_`, reject if under 2 chars (`removebg.badName`). Map Discord errors: 30008 → `removebg.emojiFull`, 30039 → `removebg.stickerFull`, 50013 → `removebg.botNoPermission`; missing message/attachment → `removebg.gone`. Success replies `removebg.emojiAdded` (shows `<:name:id>`) / `removebg.stickerAdded`. Log adds with `logger.info` (moderation-like action).

- [ ] **Step 3: Wire routing, invite permission, i18n (both languages, all keys above + command/option descriptions), README section "Background removal → emoji/sticker" (usage, Manage Expressions permission, model auto-download, RAM note), CLAUDE.md entry.**

- [ ] **Step 4: Verify**
  Run: `node -e "require('./src/commands'); require('./src/moderation/tickets')"` → no output/errors, no i18n mismatch warning.
  Run: a fake-interaction script (as done for `/repost`) feeding the cat test image through the slash `execute` → reply has a 320×320 PNG attachment and 2 buttons; a non-image attachment → ephemeral `removebg.badImage`.
  Run: `npm.cmd test` → still passes.

- [ ] **Step 5: Commit**
  `git add src/commands/removebg.js src/commands/index.js src/index.js src/commands/invite.js src/i18n/vi.js src/i18n/en.js README.md docs/superpowers` → `Add /removebg with one-click emoji and sticker creation`

After merge: `npm.cmd install`, `npm.cmd run deploy`, `Restart-Service DukeTheBot` (admin), and grant the bot Manage Expressions in existing servers.
