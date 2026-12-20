const cron = require('node-cron');
const db = require('../database');
const { getRandomQuestion, buildStats } = require('../handlers/polls');
const { pollOptionsKeyboard, pollStatsKeyboard } = require('../keyboards');

function startScheduler(bot) {
  // 07:30 — bugungi darslar
  cron.schedule('30 7 * * *', async () => {
    const groups = db.prepare('SELECT * FROM groups').all();
    const today = new Date().getDay();
    for (const g of groups) {
      const lessons = db.prepare(
        'SELECT * FROM schedules WHERE group_id = ? AND day_of_week = ? ORDER BY time'
      ).all(g.id, today);
      if (lessons.length > 0) {
        const text = '📅 *Bugungi darslar*\n' +
          lessons.map(l => `• ${l.time} - ${l.subject}${l.room ? ` (${l.room})` : ''}`).join('\n');
        await bot.telegram.sendMessage(g.id, text, { parse_mode: 'Markdown' }).catch(() => {});
      }
    }
  }, { timezone: 'Asia/Tashkent' });

  // Har daqiqa — darsdan 10 daqiqa oldin eslatma
  cron.schedule('* * * * *', async () => {
    const now = new Date();
    const minutes = now.getHours() * 60 + now.getMinutes();
    const groups = db.prepare('SELECT * FROM groups').all();
    for (const g of groups) {
      const lessons = db.prepare('SELECT * FROM schedules WHERE group_id = ?').all(g.id);
      for (const l of lessons) {
        const [h, m] = l.time.split(':').map(Number);
        if (h * 60 + m - minutes === 10) {
          await bot.telegram.sendMessage(
            g.id,
            `⏰ Keyingi dars: ${l.subject}, ${l.time}${l.room ? `, ${l.room}-xona` : ''}`,
            { parse_mode: 'Markdown' }
          ).catch(() => {});
        }
      }
    }
  });

  // 09:00 — tug'ilgan kun tabriklari
  cron.schedule('0 9 * * *', async () => {
    const d = new Date();
    const bdays = db.prepare(
      'SELECT * FROM birthdays WHERE birth_day = ? AND birth_month = ?'
    ).all(d.getDate(), d.getMonth() + 1);
    for (const b of bdays) {
      const groups = db.prepare('SELECT group_id FROM birthday_groups WHERE user_id = ?').all(b.user_id);
      for (const g of groups) {
        const member = await bot.telegram.getChatMember(g.group_id, b.user_id).catch(() => null);
        if (member) {
          const name = member.user.username ? `@${member.user.username}` : member.user.first_name;
          await bot.telegram.sendMessage(
            g.group_id,
            `🎉🎂 Bugun ${name} ning tug'ilgan kuni! Tabriklaymiz! 🥳`,
            { parse_mode: 'Markdown' }
          ).catch(() => {});
        }
      }
    }
  }, { timezone: 'Asia/Tashkent' });

  // Har soat — avtomatik so'rovnoma (30+ xabar, kuniga 3 ta, 3 soat farq)
  cron.schedule('0 * * * *', async () => {
    const today = new Date().toISOString().split('T')[0];
    const groups = db.prepare('SELECT * FROM groups').all();
    for (const g of groups) {
      const act = db.prepare('SELECT * FROM group_activity WHERE group_id = ? AND date = ?')
        .get(g.id, today);
      if (!act) continue;
      if (act.message_count <= 30 || act.daily_polls >= 3) continue;
      if (Date.now() / 1000 - (act.last_poll_time || 0) < 3 * 3600) continue;

      const q = getRandomQuestion();
      if (!q) continue;

      const res = db.prepare(
        "INSERT INTO polls (group_id, question, options, type) VALUES (?, ?, ?, 'auto')"
      ).run(g.id, q.q, JSON.stringify(q.opts));

      await bot.telegram.sendMessage(
        g.id,
        `📊 *${q.q}*`,
        { parse_mode: 'Markdown', ...pollOptionsKeyboard(res.lastInsertRowid, q.opts) }
      ).catch(() => {});

      db.prepare(
        'UPDATE group_activity SET daily_polls = daily_polls + 1, last_poll_time = ? WHERE group_id = ? AND date = ?'
      ).run(Date.now() / 1000, g.id, today);
    }
  });

  // Har daqiqa — 30 daqiqa o'tgan so'rovnomalar uchun statistika
  cron.schedule('* * * * *', async () => {
    const polls = db.prepare(
      "SELECT * FROM polls WHERE stats_sent = 0 AND (strftime('%s','now') - created_at) >= 1800"
    ).all();
    for (const p of polls) {
      const stats = buildStats(p.id);
      await bot.telegram.sendMessage(
        p.group_id,
        stats.text,
        { parse_mode: 'Markdown', ...pollStatsKeyboard(p.id) }
      ).catch(() => {});
      db.prepare('UPDATE polls SET stats_sent = 1 WHERE id = ?').run(p.id);
    }
  });

  // Yakshanba 20:00 — haftalik reyting
  cron.schedule('0 20 * * 0', async () => {
    const groups = db.prepare('SELECT * FROM groups').all();
    for (const g of groups) {
      const top = db.prepare(`
        SELECT s.user_id, s.points, gm.username, gm.first_name
        FROM scores s
        LEFT JOIN group_members gm ON gm.user_id = s.user_id AND gm.group_id = ?
        ORDER BY s.points DESC LIMIT 10
      `).all(g.id);
      if (top.length === 0) continue;
      const lines = top.map((t, i) => {
        const name = t.username ? `@${t.username}` : (t.first_name || "Noma'lum");
        return `${i + 1}. ${name} - ${t.points} ball`;
      });
      await bot.telegram.sendMessage(
        g.id,
        '🏆 *Haftalik reyting*\n' + lines.join('\n'),
        { parse_mode: 'Markdown' }
      ).catch(() => {});
    }
  }, { timezone: 'Asia/Tashkent' });
}

module.exports = { startScheduler };