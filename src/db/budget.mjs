// The @PUAbird chat budget: message_budget counts replies per budget round, codex_budget tracks the
// Codex quota window that decides when a round starts.

// @PUAbird chat replies each thread gets per budget round.
export const MESSAGE_LIMIT = 50;

export function openMessageBudget(db) {
  db.exec('CREATE TABLE IF NOT EXISTS message_budget (round INTEGER PRIMARY KEY, used INTEGER NOT NULL)');
  const getBudget = db.prepare('SELECT used FROM message_budget WHERE round = ?');
  const reserve = db.prepare(`
    INSERT INTO message_budget (round, used) VALUES (?, 1)
    ON CONFLICT(round) DO UPDATE SET used = used + 1 WHERE used < ?
  `);
  const release = db.prepare('UPDATE message_budget SET used = used - 1 WHERE round = ? AND used > 0');
  return {
    remaining: (key, limit = MESSAGE_LIMIT) => Math.max(0, limit - (getBudget.get(key)?.used ?? 0)),
    reserve: (key, limit = MESSAGE_LIMIT) => reserve.run(key, limit).changes === 1,
    release: key => release.run(key),
    // Drops finished rounds before `before`, except the round Codex currently uses.
    // Prepared on use: codex_budget is created after this store.
    prune: before => db.prepare(`
      DELETE FROM message_budget WHERE round < ? AND round NOT IN (SELECT budget_key FROM codex_budget)
    `).run(before),
  };
}

const initialBudgetKey = Number.MAX_SAFE_INTEGER;

export function openCodexBudget(db, defaultLimit, legacyDailyKey) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS codex_budget (
      id INTEGER PRIMARY KEY, budget_key INTEGER NOT NULL, reset_at INTEGER NOT NULL,
      blocked INTEGER NOT NULL, announced_dead INTEGER NOT NULL, notices INTEGER NOT NULL
    );
    INSERT OR IGNORE INTO codex_budget (id, budget_key, reset_at, blocked, announced_dead, notices)
    VALUES (1, ${initialBudgetKey}, 0, 0, 0, 0);
  `);
  const columns = new Set(db.prepare('PRAGMA table_info(codex_budget)').all().map(column => column.name));
  if (!columns.has('reply_limit')) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(`ALTER TABLE codex_budget ADD COLUMN reply_limit INTEGER NOT NULL DEFAULT ${defaultLimit}`);
      db.prepare(`
        INSERT INTO message_budget (round, used)
        SELECT budget_key, used FROM codex_budget JOIN message_budget ON round = ? WHERE id = 1
        ON CONFLICT(round) DO UPDATE SET used = MAX(message_budget.used, excluded.used)
      `).run(legacyDailyKey);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  if (!columns.has('notice_text')) db.exec("ALTER TABLE codex_budget ADD COLUMN notice_text TEXT NOT NULL DEFAULT ''");
  // Rest and revival notices used to cost one reply and carried a debt when the budget was full.
  // Only @PUAbird chat counts now, so the debt column is gone.
  if (columns.has('notice_debt')) db.exec('ALTER TABLE codex_budget DROP COLUMN notice_debt');
  const get = db.prepare('SELECT * FROM codex_budget WHERE id = 1');
  const update = db.prepare('UPDATE codex_budget SET budget_key = ?, reset_at = ?, blocked = ? WHERE id = 1');
  const mark = db.prepare("UPDATE codex_budget SET announced_dead = ?, notices = notices + 1, notice_text = '' WHERE id = 1");
  const saveNotice = db.prepare("UPDATE codex_budget SET notice_text = ? WHERE id = 1 AND notice_text = ''");
  return {
    get: () => get.get(),
    sync(snapshot, now = Date.now()) {
      const status = get.get();
      const windowReset = status.reset_at > 0 && now >= status.reset_at &&
        (snapshot.resetAt > status.reset_at || snapshot.cleared);
      const accountRecovered = status.blocked && !snapshot.blocked;
      const key = windowReset || accountRecovered ? Math.floor(now / 1000) * 1000 + 1 : status.budget_key;
      const resetAt = snapshot.resetAt || (windowReset ? 0 : status.reset_at);
      update.run(key, resetAt, Number(snapshot.blocked));
    },
    // Saves the notice once, so a restart resends the same text instead of writing a new one.
    prepareNotice(text) {
      saveNotice.run(text);
      return get.get().notice_text;
    },
    markNotice: dead => mark.run(Number(dead)),
  };
}
