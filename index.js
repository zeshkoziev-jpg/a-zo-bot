require('dotenv').config();
const express = require('express');
const path = require('path');
const { createBot } = require('./src/bot');

const app = express();
const PORT = process.env.PORT || 3000;

// Statik fayllarni (o'yinlar HTML) uzatish
app.use(express.static(path.join(__dirname, 'public')));

// Botni yaratish va ishga tushirish
const bot = createBot();

// Express serverini ishga tushirish
app.listen(PORT, () => {
  console.log(`Express server ${PORT}-portda ishlamoqda.`);
});

// Botni ishga tushirish
bot.launch()
  .then(() => console.log('Bot muvaffaqiyatli ishga tushdi!'))
  .catch((err) => console.error('Botni ishga tushirishda xatolik:', err));

// To'xtatish signalini qayta ishlash
process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));