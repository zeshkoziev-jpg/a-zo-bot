const db = require('../database');
const { groupSelectKeyboard } = require('../keyboards');

function registerBirthday(bot) {
  bot.hears('🎂 Tug\'ilgan kunim', async (ctx) => {
    if (ctx.chat.type !== 'private') return;
    const existing = db.prepare('SELECT * FROM birthdays WHERE user_id = ?').get(ctx.from.id);
    if (existing) {
      return ctx.reply(
        `Sizning tug'ilgan kuningiz: ${existing.birth_day}.${existing.birth_month}\n\nO'zgartirish uchun yangi sanani KK.OO formatida kiriting yoki o'chirish uchun /bdaydel buyrug'ini yuboring.`
      );
    }
    await ctx.reply('Tug\'ilgan kuningizni KK.OO formatida kiriting (masalan, 15.08):');
  });

  bot.command('bdaydel', async (ctx) => {
    if (ctx.chat.type !== 'private') return;
    db.prepare('DELETE FROM birthdays WHERE user_id = ?').run(ctx.from.id);
    db.prepare('DELETE FROM birthday_groups WHERE user_id = ?').run(ctx.from.id);
    await ctx.reply('Tug\'ilgan kuningiz o\'chirildi.');
  });

  bot.on('text', async (ctx, next) => {
    if (ctx.chat.type !== 'private') return next();
    const text = ctx.message.text;
    const match = text.match(/^(\d{1,2})\.(\d{1,2})$/);
    if (!match) return next();
    const day = parseInt(match[1], 10);
    const month = parseInt(match[2], 10);
    if (day < 1 || day > 31 || month < 1 || month > 12) {
      return ctx.reply('Noto\'g\'ri sana. Iltimos, KK.OO formatida kiriting (masalan, 15.08).');
    }
    db.prepare(`
      INSERT INTO birthdays (user_id, birth_day, birth_month) VALUES (?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET birth_day = ?, birth_month = ?
    `).run(ctx.from.id, day, month, day, month);

    const groups = db.prepare('SELECT * FROM groups').all();
    if (groups.length === 0) {
      return ctx.reply('Tug\'ilgan kuningiz saqlandi, lekin siz hech qanday guruhda emassiz. Tabrik yuborilmaydi.');
    }
    await ctx.reply(
      'Tug\'ilgan kuningiz saqlandi! Endi qaysi guruhlarda tabrik olishni xohlasangiz, ularni tanlang:',
      groupSelectKeyboard(groups)
    );
  });

  bot.action(/^bday_toggle_(\d+)$/, async (ctx) => {
    const groupId = parseInt(ctx.match[1], 10);
    const existing = db.prepare('SELECT * FROM birthday_groups WHERE user_id = ? AND group_id = ?')
      .get(ctx.from.id, groupId);
    if (existing) {
      db.prepare('DELETE FROM birthday_groups WHERE user_id = ? AND group_id = ?').run(ctx.from.id, groupId);
    } else {
      db.prepare('INSERT INTO birthday_groups (user_id, group_id) VALUES (?, ?)').run(ctx.from.id, groupId);
    }
    const groups = db.prepare('SELECT * FROM groups').all();
    const selected = db.prepare('SELECT group_id FROM birthday_groups WHERE user_id = ?')
      .all(ctx.from.id).map(r => r.group_id);
    await ctx.editMessageReplyMarkup(groupSelectKeyboard(groups, selected).reply_markup);
  });

  bot.action('bday_done', async (ctx) => {
    await ctx.editMessageText('✅ Tug\'ilgan kun sozlamalari saqlandi!');
  });

  return bot;
}

module.exports = registerBirthday;