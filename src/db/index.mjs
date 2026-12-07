// One SQLite file per thread. openState opens it and returns one store per area.
import { DatabaseSync } from 'node:sqlite';
import { taipeiDayAt } from '../time.mjs';
import { MESSAGE_LIMIT, openCodexBudget, openMessageBudget } from './budget.mjs';
import { openChatLog } from './chatlog.mjs';
import { openCheckins } from './checkins.mjs';
import { openRollCall } from './rollcall.mjs';

export function openState(path) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
  `);
  const budget = openMessageBudget(db);
  return {
    budget,
    rollCall: openRollCall(db),
    checkins: openCheckins(db),
    chat: openChatLog(db),
    codexBudget: openCodexBudget(db, MESSAGE_LIMIT, taipeiDayAt()),
    close: () => db.close(),
  };
}
