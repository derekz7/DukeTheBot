// Gom tất cả slash command. Thêm file mới thì require vào đây.
module.exports = [
  ...require('./music'),
  ...require('./moderation'),
  ...require('./setup'),
  ...require('./invite'),
  ...require('./stats'),
  ...require('./help'),
  ...require('./valorant'),
  ...require('./extension'),
  ...require('./avatar'),
  ...require('./animals'),
  ...require('./giveaway'),
  ...require('./members'),
  ...require('./game'),
  ...require('./repost'),
  ...require('./removebg'),
];
