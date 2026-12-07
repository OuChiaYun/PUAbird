// Schema for daily reports, goals and scheduled posts. PRAGMA user_version records which
// layout a thread database already has, so each upgrade runs once.
//   1: daily reports and goals moved into activity_records, legacy tables dropped.
//   2: activity_records.id became AUTOINCREMENT.
const schemaVersion = 2;

// Tables from earlier layouts. Their rows are copied into the current tables, then dropped.
const legacyTables = [
  'checkins', 'daily_entries', 'planned_goals', 'record_ids',
  'goals', 'goal_reports', 'thread_settings',
  'leaderboard_runs', 'goal_announcements',
];

// id is one serial number per thread, shared by daily reports and goals. AUTOINCREMENT
// guarantees a number is never handed out twice, even after a row is gone.
const recordsTable = name => `
  CREATE TABLE ${name} (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner TEXT NOT NULL REFERENCES checkin_members(owner),
    kind TEXT NOT NULL CHECK (kind IN ('daily', 'goal')),
    text TEXT NOT NULL,
    day INTEGER,
    due INTEGER,
    interaction_id TEXT UNIQUE,
    completed_by INTEGER UNIQUE REFERENCES activity_records(id),
    removed INTEGER NOT NULL DEFAULT 0,
    CHECK ((kind = 'daily' AND day IS NOT NULL AND due IS NULL AND completed_by IS NULL) OR
           (kind = 'goal' AND day IS NULL AND due IS NOT NULL))
  );
`;
const recordIndexes = `
  CREATE INDEX activity_records_daily ON activity_records (day, owner) WHERE kind = 'daily' AND removed = 0;
  CREATE INDEX activity_records_goals ON activity_records (due, owner) WHERE kind = 'goal' AND removed = 0;
`;

export function initializeRecords(db) {
  const version = db.prepare('PRAGMA user_version').get().user_version;
  if (version >= schemaVersion) return;
  // Rebuilding a table that references itself needs foreign keys off, and the pragma
  // only takes effect outside a transaction.
  const foreignKeys = db.prepare('PRAGMA foreign_keys').get().foreign_keys;
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    db.exec('BEGIN IMMEDIATE');
    try {
      if (version < 1) createFromLegacy(db);
      else addAutoincrement(db);
      if (db.prepare('PRAGMA foreign_key_check').all().length) throw new Error('資料庫升級後外鍵不一致');
      db.exec(`PRAGMA user_version = ${schemaVersion}`);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  } finally {
    db.exec(`PRAGMA foreign_keys = ${foreignKeys ? 'ON' : 'OFF'}`);
  }
}

function createFromLegacy(db) {
  db.exec(`
    ${recordsTable('activity_records')}
    ${recordIndexes}
    CREATE TABLE IF NOT EXISTS scheduled_posts (
      key TEXT PRIMARY KEY, pages TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 0
    );
  `);
  const hasTable = db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?");
  const readLegacy = table => hasTable.get(table) ? db.prepare(`SELECT * FROM ${table}`).all() : [];
  const goalIds = migrateRecords(db, readLegacy);
  migratePosts(db, readLegacy, goalIds);
  for (const table of legacyTables) db.exec(`DROP TABLE IF EXISTS ${table}`);
}

// Version 1 created activity_records without AUTOINCREMENT. Rebuild it with the same rows and
// IDs; SQLite then continues the sequence after the highest existing ID.
function addAutoincrement(db) {
  db.exec(`
    ${recordsTable('activity_records_v2')}
    INSERT INTO activity_records_v2 (id, owner, kind, text, day, due, interaction_id, completed_by, removed)
      SELECT id, owner, kind, text, day, due, interaction_id, completed_by, removed FROM activity_records;
    DROP TABLE activity_records;
    ALTER TABLE activity_records_v2 RENAME TO activity_records;
    ${recordIndexes}
  `);
}

// Goals and daily reports share one ID sequence. IDs that members have already seen are kept:
// short IDs from record_ids first, then the old goal numbers. Everything else gets the next free ID.
function migrateRecords(db, readLegacy) {
  const aliases = readLegacy('record_ids');
  const goals = readLegacy('planned_goals');
  const dailyByInteraction = new Map(
    [...readLegacy('checkins'), ...readLegacy('daily_entries')].map(entry => [entry.interaction_id, entry]),
  );
  const daily = [...dailyByInteraction.values()].sort((a, b) =>
    a.interaction_id.length - b.interaction_id.length || a.interaction_id.localeCompare(b.interaction_id));
  const goalIds = new Map(aliases.filter(row => row.goal_id != null).map(row => [row.goal_id, row.id]));
  const dailyIds = new Map(aliases.filter(row => row.daily_id != null).map(row => [row.daily_id, row.id]));
  const used = new Set(aliases.map(row => row.id));
  let highest = aliases.reduce((max, row) => Math.max(max, row.id), 0);
  for (const goal of goals) {
    if (!goalIds.has(goal.id) && !used.has(goal.id)) {
      goalIds.set(goal.id, goal.id);
      used.add(goal.id);
      highest = Math.max(highest, goal.id);
    }
  }
  const insert = db.prepare(`
    INSERT INTO activity_records (id, owner, kind, text, day, due, interaction_id, removed)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const entry of daily) {
    const id = dailyIds.get(entry.interaction_id) ?? ++highest;
    dailyIds.set(entry.interaction_id, id);
    insert.run(id, entry.owner, 'daily', entry.note, entry.day, null, entry.interaction_id, entry.deleted ?? 0);
  }
  const link = db.prepare('UPDATE activity_records SET completed_by = ? WHERE id = ?');
  for (const goal of goals) {
    const id = goalIds.get(goal.id) ?? ++highest;
    goalIds.set(goal.id, id);
    insert.run(id, goal.owner, 'goal', goal.title, null, goal.due, null, goal.removed ?? 0);
    const completion = dailyIds.get(goal.completed_by);
    if (completion != null) link.run(completion, id);
  }
  return goalIds;
}

// Leaderboard runs and goal announcements had the same shape in two tables. Keep their send
// progress under one key scheme so a restart does not post anything twice.
function migratePosts(db, readLegacy, goalIds) {
  const insert = db.prepare('INSERT OR IGNORE INTO scheduled_posts (key, pages, sent) VALUES (?, ?, ?)');
  for (const run of readLegacy('leaderboard_runs')) insert.run(`leaderboard:${run.day}`, run.pages, run.sent);
  for (const run of readLegacy('goal_announcements')) {
    const warning = /^warning:(\d+)$/.exec(run.key);
    const goalId = warning && goalIds.get(Number(warning[1]));
    if (warning && goalId == null) continue;
    insert.run(warning ? `reminder:${goalId}` : run.key, run.pages, run.sent);
  }
}
