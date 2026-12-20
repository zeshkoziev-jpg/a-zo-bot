const db = require('../database');
const { pollOptionsKeyboard, pollStatsKeyboard } = require('../keyboards');
const { getTodayDate, addPoints } = require('../utils');

const QUESTIONS = [
  { q: "Talaba uchun eng muhim nima?", opts: ["Bilim", "Do'stlar", "Stipendiya", "Uyqu"] },
  { q: "Darsga eng ko'p nima xalaqit beradi?", opts: ["Telefon", "Uyqu", "Ovqat", "Do'stlar"] },
  { q: "Eng yaxshi dam olish usuli?", opts: ["Uxlash", "O'yin o'ynash", "Sayr qilish", "Kitob o'qish"] },
  { q: "Imtihonga qanday tayyorlanasiz?", opts: ["Oxirgi kechada", "Doimiy", "Do'stlar bilan", "Tayyorlanmayman"] },
  { q: "Universitetda eng yoqadigan narsa?", opts: ["Bilim", "Do'stlar", "Kutubxona", "Kafe"] },
  { q: "Ertalabki eng muhim narsa?", opts: ["Nonushta", "Telefon", "Dush", "Uyqu"] },
  { q: "Qaysi fan eng qiyin?", opts: ["Matematika", "Fizika", "Ingliz tili", "Tarix"] },
  { q: "Bo'sh vaqtda nima qilasiz?", opts: ["O'qish", "O'yin", "Sayr", "Uxlash"] },
  { q: "Qanday transportda universitetga borasiz?", opts: ["Piyoda", "Avtobus", "Metro", "Mashina"] },
  { q: "Eng sevimli taom?", opts: ["Osh", "Shashlik", "Pizza", "Burger"] },
  // ... (50 ta savolga to'ldirish mumkin, bu yerda qisqartirilgan)
];

function getRandomQuestion(excludeIds = []) {
  const available = QUESTIONS.filter((_, i) => !excludeIds.includes(i));
  if (available.length === 0) return null;
  return available[Math.floor(Math.random() * available.length)];
}

function registerPolls(bot) {
  const manualPollState = new Map();

  // Qo'lda so'rovnoma yaratish
  bot.hears('📊 So\'rovnoma yaratish', async (ctx) => {
    if (ctx.chat.type !== 'private') return;
    manualPollState.set(ctx.from.id, { step: 'question', options: [] });
    await ctx.reply('So\'rovnoma savolini kiriting:');
  });

  bot.on('text', async (ctx, next) => {
    if (ctx.chat.type !== 'private') return next();
    const s = manualPollState.get(ctx.from.id);
    if (!s) return next();

    if (s.step === 'question') {
      s.question = ctx.message.text.trim();
      s.step = 'options';
      manualPollState.set(ctx.from.id, s);
      return ctx.reply('Endi variantlarni birma-bir kiriting (kamida 2 ta). Tugatish uchun "Tugatish" deb yozing:');
    }
    if (s.step === 'options') {
      const text = ctx.message.text.trim();
      if (text.toLowerCase() === 'tugatish') {
        if (s.options.length < 2) {
          return ctx.reply('Kamida 2 ta variant kiriting.');
        }
        s.step = 'group';
        manualPollState.set(ctx.from.id, s);
        const groups = db.prepare('SELECT * FROM groups').all();
        if (groups.length === 0) {
          manualPollState.delete(ctx.from.id);
          return ctx.reply('Siz hech qanday guruhda emassiz.');
        }
        return ctx.reply('Qaysi guruhga so\'rovnoma tashlamoqchisiz?', {
          reply_markup: {
            inline_keyboard: groups.map(g => [{ text: g.title, callback_data: `manual_poll_group_${g.id}` }]),
          },
        });
      }
      if (s.options.length >= 6) {
        return ctx.reply('Maksimum 6 ta variant kiritish mumkin. "Tugatish" deb yozing.');
      }
      s.options.push(text);
      manualPollState.set(ctx.from.id, s);
      return ctx.reply(`Variant qo'shildi (${s.options.length}/6). Yana variant kiriting yoki "Tugatish" deb yozing:`);
    }
    return next();
  });

  bot.action(/^manual_poll_group_(\d+)$/, async (ctx) => {
    const groupId = parseInt(ctx.match[1], 10);
    const s = manualPollState.get(ctx.from.id);
    if (!s || s.step !== 'group') return ctx.answerCbQuery('Jarayonni qaytadan boshlang.');
    const result = db.prepare(`
      INSERT INTO polls (group_id, question, options, type) VALUES (?, ?, ?, 'manual')
    `).run(groupId, s.question, JSON.stringify(s.options));
    const pollId = result.lastInsertRowid;
    manualPollState.delete(ctx.from.id);

    await bot.telegram.sendMessage(
      groupId,
      `📊 *${s.question}*`,
      {
        parse_mode: 'Markdown',
        ...pollOptionsKeyboard(pollId, s.options),
      }
    );
    await ctx.editMessageText('✅ So\'rovnoma guruhga tashlandi!');
  });

  // Ovoz berish
  bot.action(/^poll_vote_(\d+)_(\d+)$/, async (ctx) => {
    const pollId = parseInt(ctx.match[1], 10);
    const optionIndex = parseInt(ctx.match[2], 10);
    db.prepare(`
      INSERT INTO poll_votes (poll_id, user_id, option_index) VALUES (?, ?, ?)
      ON CONFLICT(poll_id, user_id) DO UPDATE SET option_index = ?
    `).run(pollId, ctx.from.id, optionIndex, optionIndex);
    await ctx.answerCbQuery('Ovozingiz qabul qilindi! ✅');
  });

  // Statistika yangilash
  bot.action(/^poll_refresh_(\d+)$/, async (ctx) => {
    const pollId = parseInt(ctx.match[1], 10);
    const poll = db.prepare('SELECT * FROM polls WHERE id = ?').get(pollId);
    if (!poll) return ctx.answerCbQuery('So\'rovnoma topilmadi.');
    const stats = buildStats(pollId);
    const members = db.prepare('SELECT COUNT(*) as cnt FROM group_members WHERE group_id = ?')
      .get(poll.group_id);
    const votes = db.prepare('SELECT COUNT(*) as cnt FROM poll_votes WHERE poll_id = ?').get(pollId);
    let extra = '';
    if (votes.cnt >= members.cnt && members.cnt > 0) {
      extra = '\n\n✅ Barcha a\'zolar ovoz berdi!';
    } else {
      // Yangilash tugmasi bilan yangi xabar
      await bot.telegram.sendMessage(poll.group_id, stats.text + extra, {
        parse_mode: 'Markdown',
        ...(votes.cnt < members.cnt ? pollStatsKeyboard(pollId) : {}),
      });
      return ctx.answerCbQuery('Statistika yangilandi.');
    }
    await ctx.editMessageText(stats.text + extra, { parse_mode: 'Markdown' });
    await ctx.answerCbQuery('Barcha a\'zolar ovoz berdi!');
  });

  return bot;
}

function buildStats(pollId) {
  const poll = db.prepare('SELECT * FROM polls WHERE id = ?').get(pollId);
  const options = JSON.parse(poll.options);
  const votes = db.prepare('SELECT user_id, option_index FROM poll_votes WHERE poll_id = ?').all(pollId);
  const total = votes.length;

  const counts = options.map((_, i) => votes.filter(v => v.option_index === i).length);
  const lines = options.map((opt, i) => {
    const percent = total > 0 ? Math.round((counts[i] / total) * 100) : 0;
    const bar = '█'.repeat(Math.round(percent / 10)) + '░'.repeat(10 - Math.round(percent / 10));
    return `${opt} - ${percent}% (${counts[i]} kishi)  ${bar}`;
  });

  const voters = votes.map(v => {
    const user = db.prepare('SELECT username, first_name FROM group_members WHERE user_id = ?')
      .get(v.user_id) || {};
    const name = user.username ? `@${user.username}` : (user.first_name || 'Noma\'lum');
    return `${name} - ${options[v.option_index]}`;
  });

  const text = `📈 *Natijalar (${total} kishi ovoz berdi)*\n` +
    lines.join('\n') +
    (voters.length > 0 ? '\n\n👇 *Kim qanday ovoz berdi:*\n' + voters.join('\n') : '');

  return { text, total };
}

module.exports = registerPolls;
// 50 ta tayyor savol bazasi
const QUESTIONS = [
  { q: "Eng sevimli fan?", opts: ["Matematika", "Fizika", "Ingliz tili", "Tarix"] },
  { q: "Darsga qanday kelasiz?", opts: ["Piyoda", "Avtobus", "Metro", "Mashina"] },
  { q: "Ertalab soat nechada turasiz?", opts: ["6:00", "7:00", "8:00", "9:00"] },
  { q: "Imtihonga qanday tayyorlanasiz?", opts: ["Oxirgi kechada", "Doimiy", "Guruh bilan", "Tayyorlanmayman"] },
  { q: "Bo'sh vaqtda nima qilasiz?", opts: ["O'qish", "O'yin", "Sayr", "Uxlash"] },
  { q: "Eng sevimli taom?", opts: ["Osh", "Shashlik", "Pizza", "Burger"] },
  { q: "Qaysi fasl yoqadi?", opts: ["Bahor", "Yoz", "Kuz", "Qish"] },
  { q: "Ertalab nima ichasiz?", opts: ["Choy", "Qahva", "Sut", "Hech narsa"] },
  { q: "Universitetga nima uchun keldingiz?", opts: ["Bilim", "Do'stlar", "Diplom", "Bosim"] },
  { q: "Eng sevimli sport?", opts: ["Futbol", "Basketbol", "Tennis", "Suzish"] },
  { q: "Qaysi ijtimoiy tarmoqni ko'p ishlatasiz?", opts: ["Instagram", "Telegram", "YouTube", "TikTok"] },
  { q: "Qanday kitob o'qiysiz?", opts: ["Badiiy", "Ilmiy", "Darslik", "O'qimayman"] },
  { q: "Eng qiyin fan?", opts: ["Matematika", "Fizika", "Kimyo", "Biologiya"] },
  { q: "Uyquga soat nechada yotasiz?", opts: ["21:00", "22:00", "23:00", "00:00+"] },
  { q: "Eng yaxshi dam olish?", opts: ["Uxlash", "Sayr", "Sayohat", "O'yin"] },
  { q: "Dars paytida nima qilasiz?", opts: ["Tinglaysiz", "Telefon", "Uxlaysiz", "Yozasiz"] },
  { q: "Guruhda kimni yaxshi ko'rasiz?", opts: ["Hamma", "Ba'zilar", "O'zim", "Hech kim"] },
  { q: "Qanday musiqa tinglaysiz?", opts: ["Pop", "Rok", "Rep", "Klassik"] },
  { q: "Eng sevimli kino janri?", opts: ["Komediya", "Drama", "Jangari", "Fantastika"] },
  { q: "Qanday ish qilmoqchisiz?", opts: ["IT", "Tibbiyot", "Iqtisod", "Pedagog"] },
  { q: "Eng katta orzuingiz?", opts: ["Sayohat", "Boylik", "Shon-shuhrat", "Tinchlik"] },
  { q: "Tanishuvda birinchi nima qilasiz?", opts: ["Salomlashaman", "Tabassum", "Sukunat", "Telefon"] },
  { q: "Qanday hayvon yoqadi?", opts: ["Mushuk", "It", "Ot", "Qush"] },
  { q: "Eng ko'p vaqt o'tkazadigan joy?", opts: ["Uy", "Universitet", "Kafe", "Kutubxona"] },
  { q: "Qanday telefon ishlatasiz?", opts: ["iPhone", "Samsung", "Xiaomi", "Boshqa"] },
  { q: "Eng sevimli rang?", opts: ["Ko'k", "Qizil", "Yashil", "Qora"] },
  { q: "Qanday mashina xohlaysiz?", opts: ["Mercedes", "BMW", "Tesla", "Audi"] },
  { q: "Eng katta qo'rquv?", opts: ["Balandlik", "Zulmat", "O'lim", "Yolg'izlik"] },
  { q: "Qanday superqobiliyat xohlaysiz?", opts: ["Uchish", "Ko'rinmaslik", "Vaqtni to'xtatish", "Kuch"] },
  { q: "Eng sevimli meva?", opts: ["Olma", "Banan", "Uzum", "Tarvuz"] },
  { q: "Eng yaxshi hafta kuni?", opts: ["Dushanba", "Juma", "Shanba", "Yakshanba"] },
  { q: "Qanday ichimlik yoqadi?", opts: ["Choy", "Qahva", "Sharbat", "Suv"] },
  { q: "Eng qimmatli narsa?", opts: ["Oila", "Sog'liq", "Pul", "Do'stlar"] },
  { q: "Eng yoqadigan o'yin?", opts: ["Futbol", "Shaxmat", "Kompyuter", "Kartochka"] },
  { q: "Sayohatga qayerga?", opts: ["Chet el", "Tog'ga", "Dengizga", "Qishloqqa"] },
  { q: "Qanday kasb yoqadi?", opts: ["Dasturchi", "Shifokor", "O'qituvchi", "Tadbirkor"] },
  { q: "Eng muhim fazilat?", opts: ["Halollik", "Aql", "Kuch", "Go'zallik"] },
  { q: "Qanday gapirishni yoqtirasiz?", opts: ["To'g'ridan", "Yumshoq", "Hazil", "Jim"] },
  { q: "Qanday ta'til yoqadi?", opts: ["Bir hafta", "Bir oy", "Bir kun", "Yo'q"] },
  { q: "Eng yaxshi do'st qayerdan?", opts: ["Maktab", "Universitet", "Ish", "Internet"] },
  { q: "Qanday ruhiy holatdasiz?", opts: ["Xotirjam", "Hayajonli", "Zerikkan", "Baxtli"] },
  { q: "Qanday tilda gaplashasiz?", opts: ["O'zbek", "Rus", "Ingliz", "Boshqa"] },
  { q: "Qaysi shahar yoqadi?", opts: ["Toshkent", "Samarqand", "Buxoro", "Xorazm"] },
  { q: "Eng ko'p ishlatiladigan ilova?", opts: ["Instagram", "Telegram", "YouTube", "TikTok"] },
  { q: "Qanday nonushta qilasiz?", opts: ["Non", "Tuxum", "Sut", "Hech narsa"] },
  { q: "Qanday xarid qilasiz?", opts: ["Onlayn", "Do'kondan", "Bozordan", "Hech qachon"] },
  { q: "Qanday transport ishlatasiz?", opts: ["Mashina", "Avtobus", "Piyoda", "Velosiped"] },
  { q: "Sport zalga borasizmi?", opts: ["Ha", "Yo'q", "Ba'zan", "Xohlayman"] },
  { q: "Kelajakda qanday bo'lasiz?", opts: ["Baxtli", "Boy", "Mashhur", "Tinch"] },
  { q: "Yoshingiz nechada?", opts: ["16-18", "19-21", "22-25", "26+"] },
];

// Tasodifiy savol qaytarish
function getRandomQuestion() {
  return QUESTIONS[Math.floor(Math.random() * QUESTIONS.length)];
}

// Statistika matnini yasash
function buildStats(pollId) {
  const poll = db.prepare('SELECT * FROM polls WHERE id = ?').get(pollId);
  if (!poll) return { text: "So'rovnoma topilmadi.", total: 0 };

  const options = JSON.parse(poll.options);
  const votes = db.prepare('SELECT user_id, option_index FROM poll_votes WHERE poll_id = ?').all(pollId);
  const total = votes.length;

  const counts = options.map((_, i) => votes.filter(v => v.option_index === i).length);
  const lines = options.map((opt, i) => {
    const percent = total > 0 ? Math.round((counts[i] / total) * 100) : 0;
    const filled = Math.round(percent / 10);
    const bar = '█'.repeat(filled) + '░'.repeat(10 - filled);
    return `${opt} - ${percent}% (${counts[i]} kishi)  ${bar}`;
  });

  const voters = votes.map(v => {
    const user = db.prepare(
      'SELECT username, first_name FROM group_members WHERE user_id = ?'
    ).get(v.user_id) || {};
    const name = user.username ? `@${user.username}` : (user.first_name || "Noma'lum");
    return `${name} - ${options[v.option_index]}`;
  });

  const text = `📈 *Natijalar (${total} kishi ovoz berdi)*\n` +
    lines.join('\n') +
    (voters.length > 0 ? '\n\n👇 *Kim qanday ovoz berdi:*\n' + voters.join('\n') : '');

  return { text, total };
}

// registerPolls dan oldin qo'yiladi, exports esa shu yerda:
module.exports = registerPolls;
module.exports.getRandomQuestion = getRandomQuestion;
module.exports.buildStats = buildStats;