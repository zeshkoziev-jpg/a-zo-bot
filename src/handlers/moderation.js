const db = require('../database');
const { addPoints } = require('../utils');

// 18+ tekshirish funksiyasi (hozircha stub)
async function checkNSFW(fileId) {
  // Agar Sightengine API kalitlari .env da bo'lsa, shu yerda haqiqiy tekshiruv qiling.
  // Hozircha modul o'chirilgan holatda.
  if (!process.env.SIGHTENGINE_USER || !process.env.SIGHTENGINE_SECRET) {
    return { flagged: false };
  }
  // Haqiqiy implementatsiya:
  // const Sightengine = require('sightengine')(process.env.SIGHTENGINE_USER, process.env.SIGHTENGINE_SECRET);
  // const result = await Sightengine.check(['nudity', 'wad']).set_url(fileUrl);
  // return { flagged: result.nudity.safe < 0.9 };
  return { flagged: false }; // stub
}

function registerModeration(bot) {
  bot.on(['photo', 'video', 'sticker', 'animation'], async (ctx, next) => {
    if (ctx.chat.type === 'private') return next();
    // Adminlarni tekshirmaslik
    const member = await bot.telegram.getChatMember(ctx.chat.id, ctx.from.id);
    if (['administrator', 'creator'].includes(member.status)) return next();

    // Fayl ID sini olish
    let fileId = null;
    if (ctx.message.photo) fileId = ctx.message.photo[ctx.message.photo.length - 1].file_id;
    else if (ctx.message.video) fileId = ctx.message.video.file_id;
    else if (ctx.message.sticker) fileId = ctx.message.sticker.file_id;
    else if (ctx.message.animation) fileId = ctx.message.animation.file_id;

    if (!fileId) return next();

    const result = await checkNSFW(fileId);
    if (!result.flagged) return next();

    // 18+ aniqlansa xabarni o'chirish
    try {
      await ctx.deleteMessage();
    } catch (err) {
      console.error('Xabarni o\'chirishda xatolik:', err);
      return next();
    }

    const today = new Date().toISOString().split('T')[0];
    let warning = db.prepare('SELECT * FROM warnings WHERE user_id = ? AND group_id = ?')
      .get(ctx.from.id, ctx.chat.id);

    // 24 soat ichida boshqa urinish bo'lmasa, hisobni nolga tushirish
    if (warning && (Date.now() / 1000 - warning.last_attempt) > 86400) {
      warning.count = 0;
    }

    const newCount = (warning ? warning.count : 0) + 1;
    db.prepare(`
      INSERT INTO warnings (user_id, group_id, count, last_attempt) VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id, group_id) DO UPDATE SET count = ?, last_attempt = ?
    `).run(ctx.from.id, ctx.chat.id, newCount, Date.now() / 1000, newCount, Date.now() / 1000);

    if (newCount === 1) {
      await ctx.telegram.sendMessage(
        ctx.from.id,
        `⚠️ Siz ${ctx.chat.title} guruhida 18+ kontent tashladingiz. Bu birinchi ogohlantirish.`
      );
    } else if (newCount === 2) {
      await ctx.telegram.sendMessage(
        ctx.from.id,
        `⚠️⚠️ Siz ${ctx.chat.title} guruhida yana 18+ kontent tashladingiz. Bu oxirgi ogohlantirish!`
      );
    } else if (newCount >= 3) {
      addPoints(ctx.from.id, -200);
      await ctx.telegram.sendMessage(
        ctx.from.id,
        `🚫 Siz ${ctx.chat.title} guruhida 3 marta 18+ kontent tashladingiz. 200 ball jarima!`
      );
      // Adminlarga xabar yuborish
      const admins = await bot.telegram.getChatAdministrators(ctx.chat.id);
      for (const admin of admins) {
        if (admin.user.id !== ctx.botInfo.id) {
          await ctx.telegram.sendMessage(
            admin.user.id,
            `🚨 ${ctx.from.first_name} (@${ctx.from.username || 'noma\'lum'}) ${ctx.chat.title} guruhida 3 marta 18+ kontent tashlashga urindi. 200 ball jarima qo'llanildi.`
          ).catch(() => {});
        }
      }
    }
    return; // boshqa handlerlarga o'tmaslik
  });

  return bot;
}

module.exports = registerModeration;