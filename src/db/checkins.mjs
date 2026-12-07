// Members, daily reports and goals: checkin_members, activity_records and leaderboard_settings.
import { openScheduledPosts } from './posts.mjs';
import { initializeRecords } from './schema.mjs';

export const completionsPerPage = 5;

const defaultLeaderboardTime = '22:00';

export function openCheckins(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS leaderboard_settings (id INTEGER PRIMARY KEY, time TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS checkin_members (
      owner TEXT PRIMARY KEY,
      active INTEGER NOT NULL DEFAULT 1
    );
  `);
  if (!db.prepare('PRAGMA table_info(checkin_members)').all().some(column => column.name === 'active')) {
    db.exec('ALTER TABLE checkin_members ADD COLUMN active INTEGER NOT NULL DEFAULT 1');
  }
  initializeRecords(db);
  const goals = openGoals(db);
  const posts = openScheduledPosts(db);
  function transaction(action) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = action();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  const remove = db.prepare(`
    UPDATE activity_records SET removed = 1 WHERE id = ? AND owner = ? AND removed = 0
    RETURNING id, kind
  `);
  const getTime = db.prepare('SELECT time FROM leaderboard_settings WHERE id = 1');
  const setTime = db.prepare('INSERT OR REPLACE INTO leaderboard_settings VALUES (1, ?)');
  const ensureMember = db.prepare('INSERT OR IGNORE INTO checkin_members (owner) VALUES (?)');
  const rejoinMember = db.prepare('UPDATE checkin_members SET active = 1 WHERE owner = ? AND active = 0');
  const leave = db.prepare('UPDATE checkin_members SET active = 0 WHERE owner = ? AND active = 1');
  const hasMembers = db.prepare('SELECT 1 FROM checkin_members LIMIT 1');
  const tracking = () => Boolean(hasMembers.get() || getTime.get());
  const joined = db.prepare('SELECT 1 FROM checkin_members WHERE owner = ? AND active = 1');
  const checkin = db.prepare(`
    INSERT INTO activity_records (owner, kind, day, text, interaction_id)
    SELECT ?1, 'daily', ?2, ?3, ?4
    WHERE NOT EXISTS (SELECT 1 FROM activity_records WHERE interaction_id = ?4)
    RETURNING id
  `);
  const leaderboardRows = db.prepare(`
    SELECT checkin_members.owner, record.text AS note, record.id AS record_id FROM checkin_members
    LEFT JOIN activity_records AS record ON record.owner = checkin_members.owner
      AND record.kind = 'daily' AND day = ? AND removed = 0
    WHERE active = 1
    ORDER BY checkin_members.owner, record.id
  `);
  const completions = db.prepare(`
    WITH records AS (
      SELECT member.owner, entry.text AS note, entry.kind, NULL AS due, entry.id AS record_id
      FROM checkin_members AS member
      LEFT JOIN activity_records AS entry ON entry.owner = member.owner
        AND entry.kind = 'daily' AND entry.day = ? AND entry.removed = 0
      WHERE CASE WHEN ? IS NULL THEN member.active = 1 ELSE member.owner = ? AND entry.id IS NOT NULL END
      UNION ALL
      SELECT goal.owner, goal.text, goal.kind, goal.due, goal.id
      FROM activity_records AS goal JOIN checkin_members AS member ON member.owner = goal.owner
      WHERE ? IS NULL AND member.active = 1 AND goal.kind = 'goal' AND goal.removed = 0 AND goal.completed_by IS NULL
    )
    SELECT owner, kind, note, due, record_id,
      COUNT(CASE WHEN kind = 'daily' THEN 1 END) OVER () AS total,
      COUNT(CASE WHEN kind = 'goal' THEN 1 END) OVER () AS pending_total,
      COUNT(*) OVER () AS row_count,
      ROW_NUMBER() OVER (
        PARTITION BY owner ORDER BY COALESCE(kind = 'goal', 0), due, record_id DESC
      ) AS owner_row
    FROM records
    ORDER BY owner, owner_row
    LIMIT ? OFFSET ?
  `);
  return {
    goals,
    posts,
    addGoal: (owner, title, deadline, interactionId) => transaction(() => {
      ensureMember.run(owner);
      if (!joined.get(owner)) return { optedOut: true, recordId: null };
      return { optedOut: false, recordId: goals.add(owner, title, deadline, interactionId) };
    }),
    removeRecord: (owner, id) => transaction(() => {
      const record = remove.get(id, owner);
      if (!record) return null;
      if (record.kind === 'daily') goals.reopen(record.id);
      return record.kind === 'daily' ? '每日回報' : '待辦';
    }),
    leaderboardTime: () => getTime.get()?.time ?? defaultLeaderboardTime,
    setLeaderboardTime: time => setTime.run(time),
    tracking,
    leave: owner => leave.run(owner).changes === 1,
    joined: owner => Boolean(joined.get(owner)),
    checkin(owner, day, note, interactionId, rejoin = false, goal = null) {
      return transaction(() => {
        if (goal !== null && !goals.canComplete(owner, goal)) {
          return { changes: 0, invalidGoal: true };
        }
        ensureMember.run(owner);
        if (rejoin) rejoinMember.run(owner);
        const optedOut = !joined.get(owner);
        const id = optedOut ? null : checkin.get(owner, day, note, interactionId)?.id ?? null;
        if (id !== null && goal !== null) goals.complete(goal, id);
        return { changes: id === null ? 0 : 1, optedOut, recordId: id };
      });
    },
    leaderboardRows: day => leaderboardRows.all(day),
    completions: (day, page, owner = null) => completions.all(day, owner, owner, owner,
      owner === null ? completionsPerPage : -1, owner === null ? (page - 1) * completionsPerPage : 0),
  };
}

const hour = 3_600_000;
const day = 24 * hour;

export function openGoals(db) {
  // A retried Discord interaction inserts nothing. Checking first, instead of ON CONFLICT,
  // keeps AUTOINCREMENT from spending a number on the duplicate and leaving a gap.
  const insert = db.prepare(`
    INSERT INTO activity_records (owner, kind, text, due, interaction_id)
    SELECT ?1, 'goal', ?2, ?3, ?4
    WHERE NOT EXISTS (SELECT 1 FROM activity_records WHERE interaction_id = ?4)
    RETURNING id
  `);
  const completable = db.prepare(`
    SELECT 1 FROM activity_records
    WHERE kind = 'goal' AND owner = ? AND id = ? AND removed = 0 AND completed_by IS NULL
  `);
  const complete = db.prepare('UPDATE activity_records SET completed_by = ? WHERE id = ?');
  const reopen = db.prepare('UPDATE activity_records SET completed_by = NULL WHERE completed_by = ? AND removed = 0');
  const pending = `
    SELECT goals.id, goals.owner, goals.text AS title, goals.due
    FROM activity_records AS goals JOIN checkin_members AS member ON goals.owner = member.owner
    WHERE goals.kind = 'goal' AND goals.removed = 0 AND goals.completed_by IS NULL AND member.active = 1
  `;
  const list = db.prepare(`${pending} AND goals.due < ? ORDER BY goals.owner, goals.due, goals.id`);
  const forOwner = db.prepare(`
    SELECT id, text AS title, due FROM activity_records
    WHERE kind = 'goal' AND owner = ? AND removed = 0 AND completed_by IS NULL ORDER BY due, id
  `);
  const reminders = db.prepare(`
    ${pending} AND goals.due > ? AND goals.due <= ?
    AND NOT EXISTS (SELECT 1 FROM scheduled_posts AS post
      WHERE post.key = 'reminder:' || goals.id AND post.sent > 0)
    ORDER BY goals.due, goals.id
  `);
  const pendingGoal = db.prepare(`${pending} AND goals.id = ?`);
  return {
    add: (owner, title, due, interactionId) => insert.get(owner, title, due, interactionId)?.id ?? null,
    canComplete: (owner, id) => Boolean(completable.get(owner, id)),
    complete: (id, dailyId) => complete.run(dailyId, id),
    reopen: dailyId => reopen.run(dailyId),
    list: (before = Number.MAX_SAFE_INTEGER) => list.all(before),
    forOwner: owner => forOwner.all(owner),
    forMorning: today => list.all(today + day),
    needingReminder: now => reminders.all(now, now + 2 * hour),
    pendingGoal: id => pendingGoal.get(id),
  };
}
