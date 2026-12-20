const db = require('../database');
const { dayKeyboard } = require('../keyboards');
const { getWeekdayIndex, formatTime, addMinutesToTime, registerGroupMember } = require('../utils');

const DAYS = ['Yakshanba', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'];

function registerSchedule(bot) {
  // Jadval qo'shish jarayoni uchun holat
  const state = new Map();

  bot.command('jadval', async (ctx) => {
    if (ctx.chat.type === 'private') return;
    const today = getWeekdayIndex();
    const rows = db.prepare('SELECT * FROM schedules WHERE group_id = ? ORDER BY day_of_week, time')
      .all(ctx.chat.id);
    if (rows.length === 0) {
      return ctx.reply('Bu guruh uchun hali dars jadvali kiritilmagan.');
    }
    const week = DAYS.map((day, i) => {
      const lessons = rows.filter(r => r.day_of_week === i);
      if (lessons.length === 0) return null;
      return `*${day}*\n` + lessons.map(l => `• ${l.time} - ${l.subject}${l.room ? ` (${l.room})` : ''}`).join('\n');
    }).filter(Boolean).join('\n\n');
    await ctx.reply(week, { parse_mode: 'Markdown' });
  });

  bot.command('bugun', async (ctx) => {
    if (ctx.chat.type === 'private') return;
    const today = getWeekdayIndex();
    const rows = db.prepare('SELECT * FROM schedules WHERE group_id = ? AND day_of_week = ? ORDER BY time')
      .all(ctx.chat.id, today);
    if (rows.length === 0) return ctx.reply('Bugun darslar yo\'q.');
    const text = `📅 *Bugungi darslar (${DAYS[today]})*\n` +
      rows.map(l => `• ${l.time} - ${l.subject}${l.room ? ` (${l.room})` : ''}`).join('\n');
    await ctx.reply(text, { parse_mode: 'Markdown' });
  });

  bot.command('ertaga', async (ctx) => {
    if (ctx.chat.type === 'private') return;
    const tomorrow = (getWeekdayIndex() + 1) % 7;
    const rows = db.prepare('SELECT * FROM schedules WHERE group_id = ? AND day_of_week = ? ORDER BY time')
      .all(ctx.chat.id, tomorrow);
    if (rows.length === 0) return ctx.reply('Ertaga darslar yo\'q.');
    const text = `📅 *Ertangi darslar (${DAYS[tomorrow]})*\n` +
      rows.map(l => `• ${l.time} - ${l.subject}${l.room ? ` (${l.room})` : ''}`).join('\n');
    await ctx.reply(text, { parse_mode: 'Markdown' });
  });

  // Shaxsiy chatda jadval qo'shish
  bot.hears('📅 Dars jadvalim', async (ctx) => {
    if (ctx.chat.type !== 'private') return;
    const groups = db.prepare('SELECT * FROM groups').all();
    if (groups.length === 0) {
      return ctx.reply('Siz hech qanday guruhda emassiz. Avval guruhga qo\'shiling.');
    }
    const buttons = groups.map(g => [`${g.title}`, `sched_group_${g.id}`]);
    await ctx.reply('Qaysi guruh uchun jadval kiritmoqchisiz?', {
      reply_markup: {
        inline_keyboard: groups.map(g => [{ text: g.title, callback_data: `sched_group_${g.id}` }]),
      },
    });
  });

  bot.action(/^sched_group_(\d+)$/, async (ctx) => {
    const groupId = ctx.match[1];
    // Admin ekanini tekshirish
    try {
      const member = await bot.telegram.getChatMember(groupId, ctx.from.id);
      if (!['administrator', 'creator'].includes(member.status)) {
        return ctx.answerCbQuery('Faqat guruh admini jadval kirita oladi!', { show_alert: true });
      }
    } catch (err) {
      return ctx.answerCbQuery('Guruh topilmadi yoki bot admin emas.', { show_alert: true });
    }
    state.set(ctx.from.id, { step: 'day', groupId });
    await ctx.editMessageText('Hafta kunini tanlang:', dayKeyboard());
  });

  bot.action(/^sched_day_(\d)$/, async (ctx) => {
    const day = parseInt(ctx.match[1], 10);
    const s = state.get(ctx.from.id);
    if (!s || s.step !== 'day') return ctx.answerCbQuery('Jarayonni qaytadan boshlang.');
    s.day = day;
    s.step = 'subject';
    state.set(ctx.from.id, s);
    await ctx.editMessageText('Fan nomini kiriting:');
  });

  bot.on('text', async (ctx, next) => {
    if (ctx.chat.type !== 'private') return next();
    const s = state.get(ctx.from.id);
    if (!s) return next();

    if (s.step === 'subject') {
      s.subject = ctx.message.text.trim();
      s.step = 'time';
      state.set(ctx.from.id, s);
      return ctx.reply('Boshlanish vaqtini HH:MM formatida kiriting (masalan, 09:30):');
    }
    if (s.step === 'time') {
      const timeRegex = /^([01]?\d|2[0-3]):([0-5]\d)$/;
      if (!timeRegex.test(ctx.message.text.trim())) {
        return ctx.reply('Noto\'g\'ri format. Iltimos, HH:MM formatida kiriting (masalan, 09:30):');
      }
      s.time = ctx.message.text.trim();
      s.step = 'room';
      state.set(ctx.from.id, s);
      return ctx.reply('Xona raqamini kiriting (ixtiyoriy, o\'tkazib yuborish uchun "-" yozing):');
    }
    if (s.step === 'room') {
      s.room = ctx.message.text.trim() === '-' ? '' : ctx.message.text.trim();
      try {
        db.prepare(`
          INSERT OR REPLACE INTO schedules (group_id, day_of_week, subject, time, room)
          VALUES (?, ?, ?, ?, ?)
        `).run(s.groupId, s.day, s.subject, s.time, s.room);
      } catch (err) {
        return ctx.reply('Bu dars allaqachon mavjud yoki xatolik yuz berdi.');
      }
      state.delete(ctx.from.id);
      await ctx.reply('✅ Dars jadvalga qo\'shildi! Yana dars qo\'shish uchun "📅 Dars jadvalim" tugmasini bosing.');
      return;
    }
    return next();
  });

  // Jadvalni tozalash
  bot.command('jadvaltocalash', async (ctx) => {
    if (ctx.chat.type === 'private') return;
    const member = await bot.telegram.getChatMember(ctx.chat.id, ctx.from.id);
    if (!['administrator', 'creator'].includes(member.status)) {
      return ctx.reply('Faqat admin jadvalni tozalay oladi.');
    }
    db.prepare('DELETE FROM schedules WHERE group_id = ?').run(ctx.chat.id);
    await ctx.reply('🗑 Guruh dars jadvali tozalandi.');
  });

  return bot;
}

module.exports = registerSchedule;