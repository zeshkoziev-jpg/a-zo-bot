const Database = require('better-sqlite3');
const path = require('path');

const db = new Database(path.join(__dirname, '..', 'bot.db'));
db.pragma('journal_mode = WAL');

// Barcha jadvallarni yaratish
db.exec(`
  CREATE TABLE IF NOT EXISTS groups (
    id INTEGER PRIMARY KEY,
    title TEXT,
    added_at INTEGER DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS group_members (
    group_id INTEGER,
    user_id INTEGER,
    username TEXT,
    first_name TEXT,
    PRIMARY KEY (group_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS schedules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id INTEGER,
    day_of_week INTEGER, -- 0=Yakshanba ... 6=Shanba
    subject TEXT,
    time TEXT, -- HH:MM
    room TEXT,
    UNIQUE(group_id, day_of_week, subject, time)
  );

  CREATE TABLE IF NOT EXISTS birthdays (
    user_id INTEGER PRIMARY KEY,
    birth_day INTEGER,
    birth_month INTEGER
  );

  CREATE TABLE IF NOT EXISTS birthday_groups (
    user_id INTEGER,
    group_id INTEGER,
    PRIMARY KEY (user_id, group_id)
  );

  CREATE TABLE IF NOT EXISTS polls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id INTEGER,
    question TEXT,
    options TEXT, -- JSON massiv
    type TEXT DEFAULT 'manual', -- 'auto' yoki 'manual'
    created_at INTEGER DEFAULT (strftime('%s','now')),
    stats_sent INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS poll_votes (
    poll_id INTEGER,
    user_id INTEGER,
    option_index INTEGER,
    PRIMARY KEY (poll_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS warnings (
    user_id INTEGER,
    group_id INTEGER,
    count INTEGER DEFAULT 0,
    last_attempt INTEGER DEFAULT 0,
    PRIMARY KEY (user_id, group_id)
  );

  CREATE TABLE IF NOT EXISTS matches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id INTEGER,
    game_type TEXT,
    status TEXT DEFAULT 'lobby', -- 'lobby', 'active', 'finished'
    created_at INTEGER DEFAULT (strftime('%s','now')),
    started_at INTEGER,
    finished_at INTEGER,
    message_id INTEGER
  );

  CREATE TABLE IF NOT EXISTS match_players (
    match_id INTEGER,
    user_id INTEGER,
    score INTEGER DEFAULT 0,
    finished INTEGER DEFAULT 0,
    PRIMARY KEY (match_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS scores (
    user_id INTEGER PRIMARY KEY,
    points INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS group_activity (
    group_id INTEGER,
    date TEXT, -- YYYY-MM-DD
    message_count INTEGER DEFAULT 0,
    last_poll_time INTEGER DEFAULT 0,
    daily_polls INTEGER DEFAULT 0,
    PRIMARY KEY (group_id, date)
  );
`);

module.exports = db;