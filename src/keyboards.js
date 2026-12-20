const { Markup } = require('telegraf');

function mainMenuKeyboard() {
  return Markup.keyboard([
    ['📅 Dars jadvalim', '🎂 Tug\'ilgan kunim'],
    ['📊 So\'rovnoma yaratish', '🎮 O\'yinlar va ballarim'],
    ['👥 Mening guruhlarim', 'ℹ️ Yordam'],
  ]).resize();
}

function groupSelectKeyboard(groups, selectedIds = []) {
  const buttons = groups.map(g => {
    const isSelected = selectedIds.includes(g.id);
    return [Markup.button.callback(`${isSelected ? '✅' : '⬜'} ${g.title}`, `bday_toggle_${g.id}`)];
  });
  buttons.push([Markup.button.callback('✅ Tayyor', 'bday_done')]);
  return Markup.inlineKeyboard(buttons);
}

function dayKeyboard() {
  const days = ['Yakshanba', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'];
  const buttons = days.map((day, i) => [Markup.button.callback(day, `sched_day_${i}`)]);
  return Markup.inlineKeyboard(buttons);
}

function pollOptionsKeyboard(pollId, options, showResults = false) {
  return Markup.inlineKeyboard(
    options.map((opt, i) => [Markup.button.callback(opt, `poll_vote_${pollId}_${i}`)])
  );
}

function pollStatsKeyboard(pollId) {
  return Markup.inlineKeyboard([
    [Markup.button.callback('🔄 Yangilash', `poll_refresh_${pollId}`)],
  ]);
}

function gameSelectKeyboard() {
  const games = ['snake', 'tetris', 'pong', 'memory', 'reaction'];
  const labels = { snake: '🐍 Iloncha', tetris: '🧱 Tetris', pong: '🏓 Pong', memory: '🧠 Xotira', reaction: '⚡ Reaksiya' };
  const buttons = games.map(g => [Markup.button.callback(labels[g], `game_select_${g}`)]);
  return Markup.inlineKeyboard(buttons);
}

module.exports = {
  mainMenuKeyboard,
  groupSelectKeyboard,
  dayKeyboard,
  pollOptionsKeyboard,
  pollStatsKeyboard,
  gameSelectKeyboard,
};