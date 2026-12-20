const db = require('./database');

function getTodayDate() {
  return new Date().toISOString().split('T')[0];
}

function getWeekdayIndex(date = new Date()) {
  return date.getDay();
}

function formatTime(h, m) {
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function addMinutesToTime(timeStr, minutes) {
  const [h, m] = timeStr.split(':').map(Number);
  const total = h * 60 + m + minutes;
  return formatTime(Math.floor(total / 60) % 24, total % 60);
}

function isAdmin(ctx) {
  return ctx.chat && ctx.chat.type !== 'private' && ctx.from && ctx.from.id;
}

function addPoints(userId, points) {
  db.prepare(`
    INSERT INTO scores (user_id, points) VALUES (?, ?)
    ON CONFLICT(user_id) DO UPDATE SET points = points + ?
  `).run(userId, points, points);
}

function getUserPoints(userId) {
  const row = db.prepare('SELECT points FROM scores WHERE user_id = ?').get(userId);
  return row ? row.points : 0;
}

function registerGroupMember(groupId, user) {
  db.prepare(`
    INSERT OR IGNORE INTO group_members (group_id, user_id, username, first_name)
    VALUES (?, ?, ?, ?)
  `).run(groupId, user.id, user.username || '', user.first_name || '');
}

module.exports = {
  getTodayDate,
  getWeekdayIndex,
  formatTime,
  addMinutesToTime,
  addPoints,
  getUserPoints,
  registerGroupMember,
};