# Remove background → emoji / sticker

## Why
Make server emojis and stickers quickly: a member gives the bot an image, the bot cuts out the subject and sends back a clean transparent image; a moderator can add it to the server with one click.

## Goals
- Background removal that runs on the bot's own machine: free, unlimited, images never leave the machine.
- Output already fits Discord: subject trimmed and centred in a square, emoji ≤ 256 KB, sticker 320×320 ≤ 512 KB.
- One-click "Add as emoji" / "Add as sticker" for people allowed to manage expressions.

## Non-goals
- Animated GIFs (only the first frame is used), replacing the background, manual crop/edit UI, paid API fallback.

## Anti-goals
- Holding RAM while idle: the model must not stay loaded between requests.
- Writing user images to disk (same rule as `/repost`).
- Letting regular members add emojis/stickers to the server.

## Approaches considered
1. **Local ONNX model in a child process (chosen).** `onnxruntime-node` + IS-Net (`isnet-general-use`, Apache 2.0). Spike on a hard photo (white cat on pale sky/sea): ~1.8 s, ~0.7 GB peak RSS with the ORT memory arena off, 0 MB idle because the process exits after each image. Quality is good once the mask is hardened (alpha `(v - 0.1) / 0.3`, clamped).
2. Smaller model u2netp: ~0.4 s, ~0.35 GB, but leaves light subjects half-transparent. Rejected by the owner in favour of quality.
3. BiRefNet-lite: best edges but 13 s and 7.3 GB RAM. Rejected.
4. Paid API (remove.bg / Photoroom): no local RAM, but costs per image and sends images to a third party. Not now.
5. Python rembg / `@imgly/background-removal-node`: no RAM gain (same ONNX models); Python isn't installed; imgly is AGPL in an MIT repo. Rejected.

## Design
**Entry points** (owner chose the button flow, "option B"):
- `/removebg image:<attachment>`.
- Message context menu **Apps → Remove background / Tách nền** on any message with an image (uses its first image attachment or image embed). *(my call: both, since the context menu avoids re-uploading)*

**White outline** (owner asked for it, chose 6 px): a white sticker-style outline around the subject, on by default. Made by drawing a white silhouette of the cutout at 32 offsets on a 6 px circle, then the cutout on top; the subject is fitted into `320 - 2*6 - 2` px so the outline is never clipped. `/removebg` has `outline:false` to turn it off; the context menu always adds it. The emoji is the sticker image scaled down to 128 px (outline ~2.4 px there). Known limit: background remnants the model keeps get outlined too.

**Reply** (public, so a moderator can press the buttons for a member) *(my call)*: the 320×320 transparent PNG + two buttons `removebg:emoji` and `removebg:sticker`.

**Buttons → modal → create** (stateless: the image is read back from the bot's own reply attachment):
- Only members with **Manage Expressions** can use them; others get an ephemeral "no permission".
- Modal asks for the name (emoji: 2–32 chars `a-z0-9_`; sticker: 2–30 chars, the related-emoji tag defaults to 🙂) *(my call)*.
- Emoji is resized to 128×128 before upload; sticker uses the 320×320 PNG.
- Clear messages for: server out of emoji/sticker slots, bot lacks Manage Expressions, invalid name.

**Engine** (`src/bgremove/`):
- `worker.js` runs in a child process: reads the image from stdin, runs IS-Net at 1024×1024 (fixed model input), hardens the mask, trims transparent margins, fits into 320×320, writes PNG to stdout, exits. Nothing touches the disk.
- The bot side queues requests one at a time (same promise chain as `/repost`), 60 s timeout.
- Model file `models/isnet-general-use.onnx` (~176 MB), gitignored, downloaded automatically on first use from the rembg GitHub release *(my call)*.
- Input: png/jpg/webp (gif → first frame), max 10 MB *(my call)*.

**Setup changes:** new dependency `onnxruntime-node`; `/invite` adds Manage Expressions; slash command deploy needed; README + CLAUDE.md updated; i18n vi/en for every string.

## Left to the builder
Exact i18n wording, error-code mapping details, how the worker passes errors back (exit code + stderr).
