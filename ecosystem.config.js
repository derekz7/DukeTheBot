// Cấu hình PM2 — chạy bot 24/7 trên VPS
// Dùng: pm2 start ecosystem.config.js
module.exports = {
  apps: [
    {
      name: 'discord-bot',
      script: 'src/index.js',
      cwd: __dirname,
      autorestart: true, // tự chạy lại khi bot crash
      restart_delay: 5000, // đợi 5s trước khi chạy lại (tránh restart liên tục)
      max_restarts: 50,
      max_memory_restart: '700M', // RAM vượt mức này -> restart (phòng rò rỉ bộ nhớ)
      kill_timeout: 5000,
      env: { NODE_ENV: 'production' },
      time: true, // thêm thời gian vào log của PM2
    },
  ],
};
