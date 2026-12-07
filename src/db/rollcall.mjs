// The 21:00 roll call: who speaks in the thread (speaker_activity), each round's roster,
// the lines posted and the comebacks.
import { DAY, taipeiDayAt } from '../time.mjs';

// Comebacks each member gets per round.
export const LIMIT = 3;

export function openRollCall(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS rounds (round INTEGER PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS rosters (round INTEGER PRIMARY KEY, users TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS speaker_activity (
      user_id TEXT NOT NULL,
      day INTEGER NOT NULL,
      messages INTEGER NOT NULL,
      PRIMARY KEY (user_id, day)
    );
    CREATE TABLE IF NOT EXISTS calls (
      round INTEGER NOT NULL,
      user_id TEXT NOT NULL,
      line TEXT NOT NULL,
      posted INTEGER NOT NULL DEFAULT 0,
      turns TEXT NOT NULL DEFAULT '[]',
      PRIMARY KEY (round, user_id)
    );
  `);
  const get = db.prepare('SELECT * FROM calls WHERE round = ? AND user_id = ?');
  const add = db.prepare('INSERT OR IGNORE INTO calls (round, user_id, line) VALUES (?, ?, ?)');
  const save = db.prepare('UPDATE calls SET turns = ? WHERE round = ? AND user_id = ? AND turns = ?');
  const getRoster = db.prepare('SELECT users FROM rosters WHERE round = ?');
  const recordSpeaker = db.prepare(`
    INSERT INTO speaker_activity (user_id, day, messages) VALUES (?, ?, 1)
    ON CONFLICT(user_id, day) DO UPDATE SET messages = messages + 1
  `);
  // Everyone who has spoken in this thread, with their message count over the three Taipei
  // days that end at the round (the round's own day and the two before it).
  const speakers = db.prepare(`
    SELECT user_id, SUM(CASE WHEN day >= ? AND day <= ? THEN messages ELSE 0 END) AS recent
    FROM speaker_activity GROUP BY user_id ORDER BY user_id
  `);
  return {
    get: (round, user) => get.get(round, user),
    recentOpenings: round => db.prepare(
      'SELECT line FROM calls WHERE posted = 1 AND round = ? ORDER BY rowid DESC LIMIT 15',
    ).all(round).map(row => row.line),
    add: (round, user, line) => add.run(round, user, line),
    posted: (round, user) => db.prepare('UPDATE calls SET posted = 1 WHERE round = ? AND user_id = ?').run(round, user),
    done: round => Boolean(db.prepare('SELECT 1 FROM rounds WHERE round = ?').get(round)),
    roster: round => JSON.parse(getRoster.get(round)?.users ?? 'null'),
    setRoster(round, users) {
      db.prepare('INSERT OR IGNORE INTO rosters VALUES (?, ?)').run(round, JSON.stringify(users));
      return JSON.parse(getRoster.get(round).users);
    },
    recordSpeaker: (user, at) => recordSpeaker.run(user, taipeiDayAt(at)),
    speakerCounts(round) {
      const day = taipeiDayAt(round);
      return new Map(speakers.all(day - 2 * DAY, day).map(row => [row.user_id, row.recent]));
    },
    // Marks the round done and drops rounds older than the previous one.
    finish(round) {
      db.prepare('INSERT OR IGNORE INTO rounds VALUES (?)').run(round);
      db.prepare('DELETE FROM calls WHERE round < ?').run(round - DAY);
      db.prepare('DELETE FROM rounds WHERE round < ?').run(round - DAY);
      db.prepare('DELETE FROM rosters WHERE round < ?').run(round - DAY);
    },
    saveTurn(round, user, previous, turn) {
      const turns = JSON.parse(previous);
      if (turns.length >= LIMIT) return false;
      return save.run(JSON.stringify([...turns, turn]), round, user, previous).changes === 1;
    },
  };
}
