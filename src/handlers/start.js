const db = require('../database');
const { mainMenuKeyboard } = require('../keyboards');

function registerStart(bot) {
  return async (ctx) => {
    const payload = ctx.startPayload;
    if (payload && payload.startsWith('group_')) {
      const groupId = payload.replace('group_', '');
      db.prepare(`
        INSERT OR IGNORE INTO group_members (group_id, user_id, username, first_name)
        VALUES (?, ?, ?, ?)
      `).run(groupId, ctx.from.id, ctx.from.username || '', ctx.from.first_name || '');
    }

    await ctx.reply(
      `Assalomu alaykum, ${ctx.from.first_name}! 👋\n\nMenyudan kerakli bo'limni tanlang:`,
      mainMenuKeyboard()
    );
  };
}

module.exports = registerStart;