# /speak — đọc chữ thành giọng nói (TTS)

## Mục đích
Cho người không dùng được mic "nói" trong kênh voice: gõ `/speak`, bot đọc to câu đó.

## Yêu cầu (đã chốt với chủ bot)
- Lệnh: `/speak text:<nội dung> voice:<male|female>` — chọn giọng mỗi lần dùng.
- Ngôn ngữ giọng đọc theo ngôn ngữ của server (`guildConfig.language`: vi/en).
- Server đang có hàng nhạc (đang phát hoặc tạm dừng) → từ chối, báo "đang phát nhạc".
- Chạy độc lập theo từng server; nhiều server dùng cùng lúc không ảnh hưởng nhau.

## Cách làm (Approaches)
- **A (đã chọn):** TTS tự phát qua `discord-voip` (joinVoiceChannel + AudioPlayer riêng), tách khỏi discord-player.
  Không đụng code nhạc, không hiện bảng "Đang phát".
- B (bỏ): lưu mp3 rồi đẩy vào hàng nhạc discord-player — mỗi câu hiện bảng điều khiển, lẫn vào queue.

## Thiết kế
- Engine: Microsoft Edge TTS qua package npm `msedge-tts` (miễn phí, không cần key).
  Giọng: vi → `vi-VN-NamMinhNeural` (nam) / `vi-VN-HoaiMyNeural` (nữ); en → `en-US-GuyNeural` / `en-US-JennyNeural`.
- File mới `src/music/tts.js` (hoặc `src/tts.js`): mỗi guild một state `{ connection, audioPlayer, queue[], idleTimer }` trong Map.
  Câu gửi liên tiếp được xếp hàng đọc lần lượt. Rảnh 5 phút → rời kênh, xoá state.
- Lệnh trong `src/commands/speak.js`, thêm vào `src/commands/index.js`.
- Kiểm tra trước khi đọc:
  - người gõ phải đang ở kênh voice;
  - `player.queues.get(guildId)` tồn tại → từ chối (đang phát nhạc);
  - bot đang ở kênh voice khác của cùng server vì /speak → từ chối, báo kênh đó.
- `/play` khi bot đang ở kênh vì /speak: huỷ state TTS (dừng đọc, bỏ hàng chờ) rồi để discord-player kết nối như bình thường.
- Giới hạn độ dài: 300 ký tự (option `max_length`).
- Mọi chuỗi qua i18n (`vi.js` + `en.js`), mô tả lệnh qua `describe`/`choice`. Log bằng `logger.info(guild, 'tts', ...)`.
- Phản hồi lệnh ephemeral ("Đã xếp hàng đọc") để kênh chat không bị rác.

## Để người làm quyết định
- Tên/vị trí file chính xác, cách nối stream Edge TTS (mp3) vào `createAudioResource` (ffmpeg-static đã có).
- Cần chạy lại `npm.cmd run deploy` vì thêm lệnh mới.
