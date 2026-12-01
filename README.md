# Discord Bot — Nhạc + Quản lý server

## Tính năng
- **Nhạc**: `/play` `/skip` `/stop` `/pause` `/resume` `/queue` `/nowplaying` `/volume` `/loop` `/shuffle` (YouTube, SoundCloud, Spotify…)
- **Kênh bẫy (honeypot)**: ai gửi tin vào kênh này → bị timeout ngay, xoá tin nhắn gần đây của họ ở các kênh khác, ghi log.
- **Anti-spam theo tốc độ**: gửi quá nhiều tin / lặp cùng nội dung → timeout (có thể tắt bằng `ANTISPAM_ENABLED=false`).
- **Ticket gỡ timeout**: người bị timeout nhận DM có nút **Mở ticket** → điền form giải thích → bot tạo kênh riêng **chỉ admin thấy**, có nút **Gỡ timeout / Từ chối / Ban**. Kết quả được DM lại cho người dùng, kênh ticket tự xoá.
- **Mod**: `/timeout` `/untimeout` `/clear`
- Admin (role `ADMIN_ROLE_ID` hoặc có quyền *Moderate Members*) được miễn trừ anti-spam/kênh bẫy.

> Vì sao ticket mở qua DM? Người bị timeout **không thể gửi tin hay bấm nút trong server**, nhưng vẫn tương tác được với bot qua DM.
> Nếu họ chặn DM, log sẽ ghi "User chặn DM" — admin có thể dùng `/untimeout` thủ công.

## Thiết lập Spam Catch cho từng server
Mỗi server cấu hình riêng (lưu ở `data/guilds.json`). Người có quyền **Manage Server** dùng:

| Lệnh | Tác dụng |
|---|---|
| `/setup spamcatch channel admin_role ticket_category [log_channel] [timeout_minutes]` | Bật Spam Catch, gửi bảng cảnh báo vào kênh bẫy. Bot tự kiểm tra quyền + thứ tự role và cảnh báo nếu thiếu |
| `/setup antispam enabled [max_messages] [interval_seconds] [duplicate_limit]` | Bật/tắt anti-spam theo tốc độ |
| `/setup view` | Xem cấu hình hiện tại |
| `/setup disable` | Tắt Spam Catch, xoá bảng cảnh báo |

Server chưa `/setup spamcatch` thì bot chỉ có nhạc + lệnh mod, không tự timeout ai.

## Cài đặt
1. Vào https://discord.com/developers/applications → tạo Application → tab **Bot**:
   - Copy **Token**
   - Bật **Message Content Intent**
2. Mời bot vào server (tab OAuth2 → URL Generator): scope `bot` + `applications.commands`, quyền:
   `View Channels, Send Messages, Embed Links, Manage Messages, Read Message History, Manage Channels, Moderate Members, Ban Members, Connect, Speak`
3. **Quan trọng**: trong Server Settings → Roles, kéo role của bot **lên trên** role của thành viên thường (bot không timeout được người có role cao hơn mình).
4. Tạo trong server:
   - Một kênh bẫy, ví dụ `#dont-chat-here`, ghi rõ ở topic/tin ghim: *"Đừng gửi tin vào đây, bạn sẽ bị timeout tự động"*. (Spam bot sẽ gửi vào mọi kênh nên dính bẫy.)
   - Một category `Tickets` (ẩn với @everyone)
   - Một kênh log (chỉ admin xem)
5. Bật Developer Mode trong Discord (User Settings → Advanced) để chuột phải → **Copy ID**.
6. Cấu hình:
   ```powershell
   copy .env.example .env   # rồi điền các ID
   npm install
   npm run deploy           # đăng ký slash command (chạy lại khi thêm/sửa lệnh)
   npm start
   ```

## Cấu trúc
```
src/
  index.js              # khởi động bot, route sự kiện
  config.js             # đọc .env
  deploy-commands.js    # đăng ký slash command
  commands/             # music.js, moderation.js
  music/player.js       # discord-player + extractor
  moderation/
    antispam.js         # kênh bẫy + phát hiện spam
    punish.js           # timeout, xoá tin, DM, log
    tickets.js          # luồng ticket gỡ timeout
```

## Lưu ý
- Thông tin vi phạm (để hiện trong ticket) lưu trong RAM; restart bot thì ticket vẫn tạo được nhưng mục "Lý do" sẽ là *không rõ*.
- YouTube hay thay đổi cơ chế chặn bot; nếu `/play` link YouTube lỗi, cập nhật `npm update discord-player-youtubei`.
