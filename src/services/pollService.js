const db = require('../database');

function createPoll(groupId, question, options, type = 'manual') {
  const result = db.prepare(`
    INSERT INTO polls (group_id, question, options, type) VALUES (?, ?, ?, ?)
  `).run(groupId, question, JSON.stringify(options), type);
  return result.lastInsertRowid;
}

module.exports = { createPoll };