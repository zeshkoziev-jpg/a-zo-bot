const db = require('../database');
const { gameSelectKeyboard } = require('../keyboards');
const { addPoints } = require('../utils');

const GAME_LABELS = {
  snake: '🐍 Iloncha',
  tetris: '🧱 Tetris',
  pong: '🏓 Pong',
  memory: '🧠 Xotira',
  reaction: '⚡ Reaksiya',
};

function registerGames(bot) {
  const lobbyTimers = new Map();

  bot.command('game', async (ctx) => {
    if (ctx.chat.type === 'private') {
      return ctx.reply('Bu buyruq faqat guruhlarda ishlaydi.');
    }
    // Guruhda allaqachon faol musobaqa borligini tekshirish
    const active = db.prepare(`
      SELECT * FROM matches WHERE group_id = ? AND status IN ('lobby', 'active')
    `).get(ctx.chat.id);
    if (active) {
      return ctx.reply('Bu guruhda allaqachon musobaqa davom etmoqda.');
    }
    await ctx.reply('Qaysi o\'yinda musobaqa qilmoqchisiz?', gameSelectKeyboard());
  });

  bot.action(/^game_select_(\w+)$/, async (ctx) => {
    const gameType = ctx.match[1];
    const groupId = ctx.chat.id;
    // Lobby yaratish
    const result = db.prepare(`
      INSERT INTO matches (group_id, game_type, status, message_id) VALUES (?, ?, 'lobby', ?)
    `).run(groupId, gameType, 0);
    const matchId = result.lastInsertRowid;
    const message = await ctx.reply(
      `🎮 *${GAME_LABELS[gameType]} musobaqasi*\nQatnashchilar: 0/5`,
      {
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [
            [{ text: '➕ Qo\'shilish', callback_data: `game_join_${matchId}` }],
            [{ text: '▶️ Boshlash', callback_data: `game_start_${matchId}` }],
          ],
        },
      }
    );
    db.prepare('UPDATE matches SET message_id = ? WHERE id = ?').run(message.message_id, matchId);

    // 2 daqiqadan so'ng avtomatik bekor qilish
    const timer = setTimeout(() => {
      const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
      if (match && match.status === 'lobby') {
        db.prepare('UPDATE matches SET status = ? WHERE id = ?').run('finished', matchId);
        bot.telegram.editMessageText(groupId, match.message_id, undefined, '⏰ Lobby vaqti tugadi. Musobaqa bekor qilindi.');
      }
      lobbyTimers.delete(matchId);
    }, 120000);
    lobbyTimers.set(matchId, timer);

    await ctx.answerCbQuery();
  });

  bot.action(/^game_join_(\d+)$/, async (ctx) => {
    const matchId = parseInt(ctx.match[1], 10);
    const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
    if (!match || match.status !== 'lobby') {
      return ctx.answerCbQuery('Lobby faol emas.');
    }
    const players = db.prepare('SELECT * FROM match_players WHERE match_id = ?').all(matchId);
    if (players.length >= 5) {
      return ctx.answerCbQuery('Qatnashchilar soni to\'ldi (5/5).', { show_alert: true });
    }
    const already = db.prepare('SELECT * FROM match_players WHERE match_id = ? AND user_id = ?')
      .get(matchId, ctx.from.id);
    if (already) {
      return ctx.answerCbQuery('Siz allaqachon qo\'shilgansiz.');
    }
    db.prepare('INSERT INTO match_players (match_id, user_id) VALUES (?, ?)').run(matchId, ctx.from.id);
    const newCount = players.length + 1;
    await bot.telegram.editMessageText(
      ctx.chat.id,
      match.message_id,
      undefined,
      `🎮 *${GAME_LABELS[match.game_type]} musobaqasi*\nQatnashchilar: ${newCount}/5`,
      {
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [
            [{ text: '➕ Qo\'shilish', callback_data: `game_join_${matchId}` }],
            [{ text: '▶️ Boshlash', callback_data: `game_start_${matchId}` }],
          ],
        },
      }
    );
    await ctx.answerCbQuery('Siz musobaqaga qo\'shildingiz!');
  });

  bot.action(/^game_start_(\d+)$/, async (ctx) => {
    const matchId = parseInt(ctx.match[1], 10);
    const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
    if (!match || match.status !== 'lobby') {
      return ctx.answerCbQuery('Lobby faol emas.');
    }
    const players = db.prepare('SELECT * FROM match_players WHERE match_id = ?').all(matchId);
    if (players.length < 2) {
      return ctx.answerCbQuery('Kamida 2 kishi kerak!', { show_alert: true });
    }
    // Faqat lobby yaratuvchisi boshlashi mumkin (birinchi qo'shilgan)
    const creator = players[0];
    if (creator.user_id !== ctx.from.id) {
      return ctx.answerCbQuery('Faqat lobby yaratuvchisi boshlashi mumkin.', { show_alert: true });
    }

    db.prepare('UPDATE matches SET status = ?, started_at = ? WHERE id = ?')
      .run('active', Date.now() / 1000, matchId);
    clearTimeout(lobbyTimers.get(matchId));
    lobbyTimers.delete(matchId);

    const webAppUrl = `${process.env.WEBAPP_URL}/${match.game_type}.html?matchId=${matchId}`;
    for (const p of players) {
      await bot.telegram.sendMessage(
        p.user_id,
        `🎮 Musobaqa boshlandi! O'yinni ochish uchun tugmani bosing:`,
        {
          reply_markup: {
            inline_keyboard: [[{ text: '🎮 O\'yinni boshlash', web_app: { url: webAppUrl } }]],
          },
        }
      );
    }

    await ctx.editMessageText('🚀 Musobaqa boshlandi! 3 daqiqa vaqt berildi.');
    await ctx.answerCbQuery();

    // 3 daqiqadan so'ng yakunlash
    setTimeout(() => finishMatch(bot, matchId), 180000);
  });

  // WebApp dan natija kelganda
  bot.on('web_app_data', async (ctx) => {
    try {
      const data = JSON.parse(ctx.message.web_app_data.data);
      const { game, score, matchId } = data;
      if (!matchId) return;
      const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
      if (!match || match.status !== 'active') return;

      db.prepare('UPDATE match_players SET score = ?, finished = 1 WHERE match_id = ? AND user_id = ?')
        .run(score, matchId, ctx.from.id);

      // Guruhdagi xabarni yangilash
      const players = db.prepare(`
        SELECT mp.*, gm.first_name, gm.username 
        FROM match_players mp 
        LEFT JOIN group_members gm ON gm.user_id = mp.user_id AND gm.group_id = ?
        WHERE mp.match_id = ?
      `).all(match.group_id, matchId);
      const lines = players.map(p => {
        const name = p.username ? `@${p.username}` : (p.first_name || 'Noma\'lum');
        return p.finished ? `✅ ${name}: ${p.score} ball` : `⏳ ${name}: kutilmoqda`;
      });
      const text = `🎮 *Musobaqa davom etmoqda*\n` + lines.join('\n');
      await bot.telegram.editMessageText(match.group_id, match.message_id, undefined, text, { parse_mode: 'Markdown' });
    } catch (err) {
      console.error('WebApp data xatolik:', err);
    }
  });

  bot.command('reyting', async (ctx) => {
    if (ctx.chat.type === 'private') return;
    const top = db.prepare(`
      SELECT s.user_id, s.points, gm.username, gm.first_name
      FROM scores s
      LEFT JOIN group_members gm ON gm.user_id = s.user_id AND gm.group_id = ?
      ORDER BY s.points DESC LIMIT 10
    `).all(ctx.chat.id);
    if (top.length === 0) {
      return ctx.reply('Hali hech kim ball to\'plamagan.');
    }
    const lines = top.map((t, i) => {
      const name = t.username ? `@${t.username}` : (t.first_name || 'Noma\'lum');
      return `${i + 1}. ${name} - ${t.points} ball`;
    });
    await ctx.reply('🏆 *Haftalik reyting*\n' + lines.join('\n'), { parse_mode: 'Markdown' });
  });

  return bot;
}

function finishMatch(bot, matchId) {
  const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
  if (!match || match.status !== 'active') return;

  const players = db.prepare('SELECT * FROM match_players WHERE match_id = ? ORDER BY score DESC')
    .all(matchId);
  const points = [100, 50, 30, 20, 10];
  const lines = players.map((p, i) => {
    addPoints(p.user_id, points[i] || 0);
    const name = db.prepare('SELECT username, first_name FROM group_members WHERE user_id = ?')
      .get(p.user_id) || {};
    return `${i + 1}. ${name.username ? '@' + name.username : (name.first_name || 'Noma\'lum')} - ${p.score} ball (+${points[i] || 0} ball)`;
  });

  db.prepare('UPDATE matches SET status = ?, finished_at = ? WHERE id = ?')
    .run('finished', Date.now() / 1000, matchId);

  bot.telegram.sendMessage(
    match.group_id,
    `🏁 *Musobaqa yakunlandi!*\n\n` + lines.join('\n'),
    { parse_mode: 'Markdown' }
  );
}

module.exports = registerGames;