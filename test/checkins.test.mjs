import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { MessageFlags, PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import { checkinCommands, handleCheckinCommand } from '../src/commands.mjs';
import { openCheckins } from '../src/db/checkins.mjs';
import { openState } from '../src/db/index.mjs';
import { buildMorningBoard, goalBoard, goalDeadline, morningGoalTime, nextMorningAt } from '../src/goals.mjs';
import { formatId, parseId } from '../src/ids.mjs';
import { buildDailyLeaderboard, noteOf, scheduledLeaderboardDay } from '../src/leaderboard.mjs';
import { noteFallback } from '../src/persona/lines.mjs';
import { DAY, taipeiDayAt } from '../src/time.mjs';

const day = taipeiDayAt(Date.parse('2026-12-07T21:00:00+08:00'));
const owner = '111';
const other = '222';

test('待辦預設 22:00 截止，早上 11:00 的公告列出所有人還沒完成的待辦', async t => {
  const state = openState(':memory:');
  t.after(() => state.close());
  const { checkins } = state;
  const hour = 3_600_000;
  const created = await invoke(checkins, 'goal', '401', { action: 'add', title: '補登入測試' }, owner, async (task, input) => {
    assert.equal(task, '新增待辦接話');
    assert.deepEqual(input, { title: '補登入測試', minutesLeft: 12 * 60 });
    return 'flag 立了，晚上十點對答案。';
  });
  assert.match(created.content, /^\*\*<@111> 新增待辦\*\*\n> 補登入測試\n-# ID 00000001｜截止 <t:\d+:f>\n\nflag 立了，晚上十點對答案。$/);
  const fallback = await invoke(checkins, 'goal', '415', { action: 'add', title: '練習', deadline: '23:00' }, owner, async () => null);
  assert.match(fallback.content, /-# ID 00000002｜截止 <t:\d+:f>\n\n\S/);
  await invoke(checkins, 'remove', '416', { id: '2' });
  const pending = await invoke(checkins, 'my-summary', '400');
  assert.equal(pending.flags, MessageFlags.Ephemeral);
  assert.match(pending.content, /^\*\*我的進度｜今天（台灣時間）\*\*\n\n\*\*完成 0 筆、待辦 1 件\*\*\n完成：\n- 今天還沒有完成紀錄\n\n待辦：\n- #00000001 補登入測試｜截止 2026-12-07 22:00\n/);
  const board = await invoke(checkins, 'leaderboard', '398');
  assert.equal(board.flags, MessageFlags.Ephemeral);
  assert.deepEqual(messages(board), [
    '**今日進度排行榜（台灣時間）**\n第 1 名｜<@111>｜完成 0 筆、待辦 1 件\n\n-# 每個人的完成事項和待辦在下面。只有你看得到；晚上 22:00 會在串裡公開發布附 Summary 的晚間榜單。',
    '**第 1 名｜<@111>｜完成 0 筆、待辦 1 件**\n完成：\n- 今天還沒有完成紀錄\n\n待辦：\n- #00000001 補登入測試｜截止 2026-12-07 22:00',
  ]);
  assert.doesNotMatch((await invoke(checkins, 'my-summary', '399', {}, other)).content, /補登入測試/);
  assert.equal(checkins.goals.list()[0].due, day + 22 * hour);
  assert.equal(goalDeadline(undefined, day, day + 23 * hour), null);
  assert.equal(goalDeadline('2027-02-30 19:30', day, day), null);
  assert.equal(goalDeadline('19:30', day, day), day + 19.5 * hour);
  assert.equal(scheduledLeaderboardDay(day + 10 * hour, day, morningGoalTime), null);
  assert.equal(scheduledLeaderboardDay(day + 11 * hour, day, morningGoalTime), day);
  assert.match(goalBoard(checkins.goals.list(), '早安，大家今天的待辦', day + 11 * hour)[0], /<@111>[\s\S]*補登入測試/);

  // The morning board lists every open goal, including ones due on a later day.
  await invoke(checkins, 'goal', '402', { action: 'add', title: '明天整理文件', deadline: '2026-12-08 19:30' });
  assert.deepEqual(checkins.goals.list().map(goal => goal.id), [1, 3]);
  assert.match((await invoke(checkins, 'remove', '403', { id: '00000003' }, other)).content, /找不到/);
  assert.match((await invoke(checkins, 'remove', '404', { id: '00000003' })).content, /已移除待辦 #00000003/);
  assert.match((await invoke(checkins, 'goal', '405', { action: 'done', id: '00000001', note: '不是我的' }, other)).content, /找不到/);
  assert.equal(checkins.joined(other), false);

  const daily = await invoke(checkins, 'goal', '406', { action: 'done', id: '00000001', note: '測試全部通過' });
  assert.match(daily.content, /^\*\*<@111> 的每日進度｜完成待辦 #00000001\*\*\n> 測試全部通過\n-# ID 00000004$/);
  assert.deepEqual(checkins.goals.list(), []);
  assert.match((await invoke(checkins, 'my-summary', '408')).content, /完成 1 筆、待辦 0 件[\s\S]*測試全部通過[\s\S]*待辦：\n- 沒有待辦/);
  await invoke(checkins, 'remove', '407', { id: '4' });
  assert.deepEqual(checkins.goals.list().map(goal => goal.id), [1]);
  assert.match(goalBoard(checkins.goals.list(), '今晚還沒完成的待辦', day + 22 * hour)[0], /已逾期/);

  // /goal done completes the goal and posts it like a daily report, using the title when no note is given.
  assert.match((await invoke(checkins, 'goal', '409', { action: 'done', id: '00000001' }, other)).content, /找不到/);
  assert.match((await invoke(checkins, 'goal', '410', { action: 'done', id: 'abc' })).content, /8 位數字/);
  const done = await invoke(checkins, 'goal', '411', { action: 'done', id: '1' });
  assert.match(done.content, /^\*\*<@111> 的每日進度｜完成待辦 #00000001\*\*\n> 補登入測試\n-# ID 00000005$/);
  assert.deepEqual(checkins.goals.forOwner(owner), []);
  assert.match((await invoke(checkins, 'goal', '412', { action: 'done', id: '1' })).content, /找不到/);
  await invoke(checkins, 'goal', '413', { action: 'add', title: '寫文件' });
  const noted = await invoke(checkins, 'goal', '414', { action: 'done', id: '00000006', note: '文件寫完還順便修了錯字' });
  assert.match(noted.content, /完成待辦 #00000006\*\*\n> 文件寫完還順便修了錯字\n-# ID 00000007$/);
});

// Every message a command sent, the reply first and then any follow-ups.
function messages(result) {
  return [result.content, ...result.followUps ?? []];
}

async function invoke(checkins, commandName, id, options = {}, user = owner, dailyReply) {
  let result;
  let deferred = false;
  await handleCheckinCommand({
    commandName, id, user: { id: user }, memberPermissions: options.permissions,
    createdTimestamp: options.at ?? day + 10 * 3_600_000,
    options: {
      getInteger: key => options[key],
      getString: key => options[key],
      getBoolean: key => options[key],
      getSubcommand: () => options.action,
      getUser: key => options[key],
    },
    reply: async payload => {
      assert.equal(deferred, false);
      result = payload;
    },
    deferReply: async () => { deferred = true; },
    editReply: async payload => {
      assert.equal(deferred, true);
      assert.equal(result, undefined);
      result = payload;
    },
    followUp: async payload => {
      assert.equal(payload.flags, MessageFlags.Ephemeral);
      result.followUps = [...result.followUps ?? [], payload.content];
    },
  }, checkins, day, dailyReply);
  return result;
}

test('公開回報和完成清單按人分組，同日多筆可以累計', async t => {
  const state = openState(':memory:');
  const otherThread = openState(':memory:');
  t.after(() => { state.close(); otherThread.close(); });
  const { checkins } = state;
  const commands = checkinCommands.map(command => command.toJSON());
  assert.equal(commands.some(command => ['report', 'progress', 'join', 'daily-remove'].includes(command.name)), false);
  assert.deepEqual(commands.find(command => command.name === 'goal').options.map(option => option.name), ['add', 'done']);
  assert.equal(checkins.joined(owner), false);
  const first = await invoke(checkins, 'daily', '13', { note: '今天做完10個待辦' }, owner, async () => null);
  assert.match(first.content, /你怎麼做那麼快/);
  assert.equal(checkins.joined(owner), true);
  const second = await invoke(checkins, 'daily', '14', { note: '開 PR\n等 review' }, owner, async (task, { note }) => {
    assert.equal(task, '每日回報接話');
    assert.equal(checkins.completions(day, owner).at(-1).note, note);
    return 'PR 都開了，下一題叫等 review。';
  });
  assert.match(second.content, /^\*\*<@111> 的每日進度\*\*\n> 開 PR\n> 等 review\n-# ID 00000002\n\nPR 都開了/);
  assert.equal(second.flags, MessageFlags.SuppressEmbeds);
  assert.deepEqual(second.allowedMentions, { parse: [] });
  assert.equal(checkins.checkin(owner, day, '重送', '13').changes, 0);
  checkins.checkin(other, day, '已發版', '15');
  checkins.checkin('333', day - DAY, '昨天完成', '16');
  checkins.checkin(owner, day - 6 * DAY, '七日內', '10');
  checkins.checkin(owner, day - 7 * DAY, '七日外', '09');
  const board = await invoke(checkins, 'leaderboard', '16');
  assert.equal(board.content, '**今日進度排行榜（台灣時間）**\n第 1 名｜<@111>｜完成 2 筆、待辦 0 件\n第 2 名｜<@222>｜完成 1 筆、待辦 0 件\n第 3 名｜<@333>｜完成 0 筆、待辦 0 件\n\n-# 每個人的完成事項和待辦在下面。只有你看得到；晚上 22:00 會在串裡公開發布附 Summary 的晚間榜單。');
  assert.match(board.followUps[0], /^\*\*第 1 名｜<@111>｜完成 2 筆、待辦 0 件\*\*\n完成：\n- #00000001 今天做完10個待辦\n- #00000002 開 PR 等 review\n\n待辦：\n- 沒有待辦\n\n\*\*第 2 名｜<@222>｜完成 1 筆、待辦 0 件\*\*\n完成：\n- #00000003 已發版\n/);
  assert.match(board.followUps[0], /第 3 名｜<@333>｜完成 0 筆、待辦 0 件\*\*\n完成：\n- 今天還沒有完成紀錄/);
  // More finished items move a member up; the same count shares a rank.
  checkins.checkin(other, day, '寫文件', 'rank-1');
  checkins.checkin('333', day, '修 CI', 'rank-2');
  checkins.checkin('333', day, '補測試', 'rank-3');
  const reranked = (await invoke(checkins, 'leaderboard', 'rank-4')).content;
  assert.deepEqual([...reranked.matchAll(/第 (\d) 名｜<@(\d+)>｜完成 (\d) 筆/g)].map(match => match.slice(1).join(' ')),
    ['1 111 2', '1 222 2', '1 333 2']);
  checkins.checkin('333', day, '發版', 'rank-5');
  assert.match((await invoke(checkins, 'leaderboard', 'rank-6')).content, /^\*\*今日進度排行榜[^\n]*\n第 1 名｜<@333>｜完成 3 筆、待辦 0 件\n第 2 名｜<@111>[^\n]*\n第 2 名｜<@222>/);
  assert.doesNotMatch(board.content, /七日內|七日外|昨天完成/);
  assert.equal(otherThread.checkins.joined(owner), false);
  await invoke(checkins, 'leave', '18');
  assert.deepEqual([...new Set(checkins.completions(day).map(row => row.owner))], [other, '333']);
  assert(checkins.completions(day + DAY).every(row => row.note === null));
  // Reporting again after /leave brings the member back.
  const paused = await invoke(checkins, 'daily', '19', { note: '想測試' });
  assert.notEqual(paused.flags, MessageFlags.Ephemeral);
  assert.equal(checkins.joined(owner), true);
  assert.deepEqual(commands.find(command => command.name === 'daily').options.map(option => option.name), ['note']);
});

test('舊版資料搬進統一的資料表後刪除舊表，ID、提醒與榜單進度都保留', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`
      CREATE TABLE checkin_members (owner TEXT PRIMARY KEY);
      INSERT INTO checkin_members VALUES ('111');
      CREATE TABLE checkins (owner TEXT, day INTEGER, note TEXT, interaction_id TEXT, PRIMARY KEY (owner, day));
      INSERT INTO checkins VALUES ('111', ${day}, '舊版紀錄', '10');
      CREATE TABLE goals (id INTEGER PRIMARY KEY, title TEXT);
      INSERT INTO goals VALUES (1, '舊版目標');
      CREATE TABLE planned_goals (
        id INTEGER PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL, due INTEGER NOT NULL,
        removed INTEGER NOT NULL DEFAULT 0, completed_by TEXT UNIQUE
      );
      INSERT INTO planned_goals (id, owner, title, due) VALUES (7, '111', '既有待辦', ${day + DAY});
      CREATE TABLE leaderboard_runs (day INTEGER PRIMARY KEY, pages TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 0);
      INSERT INTO leaderboard_runs VALUES (${day}, '["舊榜單"]', 1);
      CREATE TABLE goal_announcements (key TEXT PRIMARY KEY, pages TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 0);
      INSERT INTO goal_announcements VALUES ('warning:7', '["已提醒"]', 1), ('morning:${day}', '["早安"]', 0);
    `);
    const checkins = openCheckins(db);
    assert.equal(checkins.joined(owner), true);
    assert.equal(checkins.completions(day, owner)[0].note, '舊版紀錄');
    assert.equal(checkins.completions(day, owner)[0].record_id, 8);
    assert.equal(openCheckins(db).goals.forOwner(owner)[0].id, 7);
    assert.equal(openCheckins(db).leaderboardRows(day).length, 1);
    assert.deepEqual(checkins.posts.get(`leaderboard:${day}`), { pages: ['舊榜單'], sent: 1 });
    assert.deepEqual(checkins.posts.get('reminder:7'), { pages: ['已提醒'], sent: 1 });
    assert.deepEqual(checkins.posts.get(`morning:${day}`), { pages: ['早安'], sent: 0 });
    assert.equal(checkins.removeRecord(owner, 8), '每日回報');
    assert.deepEqual(openCheckins(db).completions(day, owner), []);
    const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").all().map(row => row.name);
    assert.deepEqual(tables, ['activity_records', 'checkin_members', 'leaderboard_settings', 'scheduled_posts', 'sqlite_sequence']);
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, 2);
  } finally {
    db.close();
  }
});

test('每日榜單預設 22:00，管理者可改時間且跨午夜能補發', async t => {
  const state = openState(':memory:');
  t.after(() => state.close());
  const { checkins } = state;
  const hour = 3_600_000;
  assert.equal(checkins.leaderboardTime(), '22:00');
  assert.equal(scheduledLeaderboardDay(day + 21 * hour, day, '22:00'), null);
  assert.equal(scheduledLeaderboardDay(day + 22 * hour, day, '22:00'), day);
  assert.equal(scheduledLeaderboardDay(day + 23 * hour, day, '22:00'), null);
  assert.equal(scheduledLeaderboardDay(day + DAY + 60_000, day + DAY, '23:59'), day);
  assert.match((await invoke(checkins, 'bird-settings', '31', { time: '19:15' })).content, /需要管理/);
  const permissions = new PermissionsBitField(PermissionFlagsBits.ManageThreads);
  assert.match((await invoke(checkins, 'bird-settings', '32', { time: '24:01', permissions })).content, /HH:MM/);
  await invoke(checkins, 'bird-settings', '33', { time: '19:15', permissions });
  assert.equal(checkins.leaderboardTime(), '19:15');
  assert.equal(checkins.tracking(), true);
  assert.match((await invoke(checkins, 'bird-help', '34')).content, /^- .*\/daily[\s\S]*19:15/);
  checkins.posts.save(`leaderboard:${day}`, ['第一頁', '第二頁']);
  checkins.posts.advance(`leaderboard:${day}`, 1);
  checkins.posts.save(`leaderboard:${day}`, ['重跑']);
  assert.deepEqual(checkins.posts.get(`leaderboard:${day}`), { pages: ['第一頁', '第二頁'], sent: 1 });
});

test('晚間榜單先單獨發排名，再逐筆列出回報、個人 Summary 和 Note', async () => {
  const seen = [];
  const bird = async (task, context) => {
    if (task === '榜單 Note') {
      assert.deepEqual(context.goals, ['補文件']);
      assert.ok(context.records.includes('別人的回報'));
      return '明天一定會更好，因為我已經替你們答應了。';
    }
    seen.push(context.records);
    return '測'.repeat(390);
  };
  const rows = [
    { owner: '阿巴', note: '第一筆' }, { owner: '阿凱', note: '別人的回報' }, { owner: '阿巴', note: '第二筆' },
    ...['甲', '乙', '丙', '丁', '戊'].map(owner => ({ owner, note: '今日回報' })),
    { owner: '小林', note: null },
  ];
  const pages = await buildDailyLeaderboard(rows, bird, '今天完成了什麼', [{ title: '補文件' }]);
  assert.deepEqual(seen.slice(0, 2), [['第一筆', '第二筆'], ['別人的回報']]);
  assert.deepEqual(seen.at(-1), []);
  assert.equal(pages[0], '**今天完成了什麼｜8 筆回報**\n第 1 名｜阿巴｜2 筆\n第 2 名｜阿凱｜1 筆\n第 2 名｜甲｜1 筆\n第 2 名｜乙｜1 筆\n第 2 名｜丙｜1 筆\n第 2 名｜丁｜1 筆\n第 2 名｜戊｜1 筆\n第 8 名｜小林｜0 筆');
  assert(pages.length > 2);
  assert(pages.every(page => page.length <= 2000));
  assert.match(pages[1], /^\*\*第 1 名｜阿巴｜2 筆\*\*\n- 第一筆\n- 第二筆\n\*\*Summary\*\*：/);
  const details = pages.slice(1).join('\n');
  assert.match(details, /\*\*第 2 名｜阿凱｜1 筆\*\*\n- 別人的回報\n\*\*Summary\*\*：/);
  assert.match(details, /第 8 名｜小林｜0 筆\*\*\n- 今天沒有回報。\n\*\*Summary\*\*：/);
  assert.doesNotMatch(details, /全體 Summary/);
  assert.match(pages.at(-1), /\*\*Note\*\*\n明天一定會更好，因為我已經替你們答應了。$/);
});

test('重複回報照樣列出，個人總結不重複餵給模型，模型失敗時改用備用句', async () => {
  const note = '刷了 Largest Rectangle in Histogram';
  const pages = await buildDailyLeaderboard([
    { owner: '阿巴', note }, { owner: '阿巴', note },
  ], async (task, context) => {
    if (task === '榜單成員總結') {
      assert.deepEqual(context.records, [note]);
    } else {
      assert.equal(task, '榜單 Note');
      assert.deepEqual(context.records, [note]);
    }
    return null;
  });
  assert.equal(pages.length, 2);
  assert.equal(pages[0], '**今天完成了什麼｜2 筆回報**\n第 1 名｜阿巴｜2 筆');
  assert.ok(pages[1].startsWith(`**第 1 名｜阿巴｜2 筆**\n- ${note}\n- ${note}\n**Summary**：今天完成了 1 件事。明天可以從最後一件的下一步接著做，做完記得用 /daily 留下結果。\n\n**Note**\n`));
  const fallbackNotes = new Set(Array.from({ length: 20 }, (_, index) => noteFallback(() => index % 6)));
  assert.ok(fallbackNotes.has(noteOf(pages)));
  assert.equal(fallbackNotes.size, 6);
  assert.ok([...fallbackNotes].every(line => !line.includes('明天')));
});

test('Note 會拿到前幾晚的 Note，避免重複', async t => {
  const state = openState(':memory:');
  t.after(() => state.close());
  const { posts } = state.checkins;
  posts.save(`leaderboard:${day - 2 * DAY}`, ['排名', '細節\n\n**Note**\n前天的毒雞湯']);
  posts.save(`leaderboard:${day - DAY}`, ['排名', '細節\n\n**Note**\n昨天的毒雞湯']);
  posts.save(`morning:${day}`, ['早安']);
  const recent = posts.latest('leaderboard', 7).map(noteOf);
  assert.deepEqual(recent, ['昨天的毒雞湯', '前天的毒雞湯']);
  let seen;
  await buildDailyLeaderboard([{ owner: '阿巴', note: '寫測試' }], async (task, context) => {
    if (task === '榜單 Note') seen = context.recentNotes;
    return '一句話';
  }, '今天完成了什麼', [], recent);
  assert.deepEqual(seen, ['昨天的毒雞湯', '前天的毒雞湯']);
});

test('個人總結僅限本人，支援日期和長清單，且只能移除自己的回報', async t => {
  const state = openState(':memory:');
  t.after(() => state.close());
  const { checkins } = state;
  const id = '123456789012345678';
  checkins.checkin(owner, day, '補登入測試', id);
  checkins.checkin(other, day, '另一個人的回報', '123456789012345679');
  const summary = await invoke(checkins, 'my-summary', '21', { date: '20261207' });
  assert.equal(summary.flags, MessageFlags.Ephemeral);
  assert.match(summary.content, /- #00000001 補登入測試/);
  assert.doesNotMatch(summary.content, /另一個人的回報/);
  assert.match((await invoke(checkins, 'my-summary', '22')).content, /^\*\*我的進度｜今天（台灣時間）\*\*/);
  assert.match((await invoke(checkins, 'my-summary', '23', { date: '20260230' })).content, /請輸入有效日期/);
  assert.match((await invoke(checkins, 'remove', '24', { id: '#00000001' }, other)).content, /找不到/);
  assert.match((await invoke(checkins, 'remove', '25', { id: '#00000001' })).content, /已移除每日回報/);
  assert.deepEqual(checkins.completions(day, owner), []);
  for (let index = 0; index < 20; index++) {
    checkins.checkin(owner, day, `事項 ${index} ${'測'.repeat(90)}`, String(123456789012345680n + BigInt(index)));
  }
  // Too long for one message: sent as several, every one within Discord's limit, nothing dropped.
  const longSummary = messages(await invoke(checkins, 'my-summary', '26'));
  assert(longSummary.length > 1);
  assert(longSummary.every(content => content.length <= 2000));
  assert.match(longSummary[0], /^\*\*我的進度｜今天（台灣時間）\*\*\n\n\*\*完成 20 筆、待辦 0 件\*\*/);
  assert.match(longSummary.join('\n'), /事項 0 [\s\S]*事項 19 /);
  const longBoard = messages(await invoke(checkins, 'leaderboard', '27'));
  assert.match(longBoard[0], /^\*\*今日進度排行榜（台灣時間）\*\*\n第 1 名｜<@111>｜完成 20 筆、待辦 0 件\n第 2 名｜<@222>/);
  assert(longBoard.length > 2);
  assert(longBoard.every(content => content.length <= 2000));
  assert.match(longBoard.slice(1).join('\n'), /^\*\*第 1 名｜<@111>[\s\S]*事項 19 [\s\S]*\*\*第 2 名｜<@222>/);
  assert.deepEqual(checkinCommands.find(command => command.name === 'leaderboard').toJSON().options, []);
});

test('待辦和每日回報用同一種 ID：共用短 ID、以互動 ID 防重複，移除後不重用', t => {
  const state = openState(':memory:');
  t.after(() => state.close());
  const { checkins } = state;
  const original = '123456789012345678';
  assert.equal(checkins.checkin(owner, day, '第一筆', original).recordId, 1);
  assert.equal(checkins.checkin(owner, day, '重送', original).changes, 0);
  assert.deepEqual(checkins.addGoal(owner, '整理設定檔', day + DAY, '223456789012345678'), { optedOut: false, recordId: 2 });
  assert.deepEqual(checkins.addGoal(owner, '重送', day + DAY, '223456789012345678'), { optedOut: false, recordId: null });
  assert.equal(checkins.goals.forOwner(owner).length, 1);
  assert.equal(checkins.goals.forOwner(owner)[0].id, 2);
  assert.equal(checkins.checkin(owner, day, '整理完了', '123456789012345679', false, 2).recordId, 3);
  assert.deepEqual(checkins.goals.forOwner(owner), []);
  assert.equal(checkins.removeRecord(other, 3), null);
  assert.equal(checkins.removeRecord(owner, 3), '每日回報');
  assert.equal(checkins.removeRecord(owner, 1), '每日回報');
  assert.equal(checkins.removeRecord(owner, 2), '待辦');
  assert.equal(checkins.removeRecord(owner, 2), null);
  assert.equal(checkins.checkin(owner, day, '第四筆', '123456789012345680').recordId, 4);
  assert.equal(checkins.addGoal(owner, '下一件', day + DAY, '223456789012345679').recordId, 5);
});

test('流水號由 AUTOINCREMENT 保證：最後一筆就算被實際刪掉，號碼也不會重發', () => {
  const db = new DatabaseSync(':memory:');
  try {
    const checkins = openCheckins(db);
    assert.equal(checkins.checkin(owner, day, '第一筆', '1').recordId, 1);
    assert.equal(checkins.checkin(owner, day, '第二筆', '2').recordId, 2);
    db.exec('DELETE FROM activity_records WHERE id = 2');
    assert.equal(checkins.addGoal(owner, '待辦', day + DAY, '3').recordId, 3);
  } finally {
    db.close();
  }
});

test('已升級到第 1 版的資料庫會重建成 AUTOINCREMENT，編號、連結和刪除狀態都不變', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`
      CREATE TABLE checkin_members (owner TEXT PRIMARY KEY, active INTEGER NOT NULL DEFAULT 1);
      INSERT INTO checkin_members VALUES ('111', 1);
      CREATE TABLE activity_records (
        id INTEGER PRIMARY KEY,
        owner TEXT NOT NULL REFERENCES checkin_members(owner),
        kind TEXT NOT NULL CHECK (kind IN ('daily', 'goal')),
        text TEXT NOT NULL, day INTEGER, due INTEGER,
        interaction_id TEXT UNIQUE,
        completed_by INTEGER UNIQUE REFERENCES activity_records(id),
        removed INTEGER NOT NULL DEFAULT 0,
        CHECK ((kind = 'daily' AND day IS NOT NULL AND due IS NULL AND completed_by IS NULL) OR
               (kind = 'goal' AND day IS NULL AND due IS NOT NULL))
      );
      INSERT INTO activity_records (id, owner, kind, text, day, due, interaction_id, completed_by, removed) VALUES
        (1, '111', 'goal', '已完成的待辦', NULL, ${day + DAY}, NULL, 3, 0),
        (2, '111', 'daily', '刪掉的回報', ${day}, NULL, '20', NULL, 1),
        (3, '111', 'daily', '完成回報', ${day}, NULL, '30', NULL, 0),
        (4, '111', 'goal', '還沒做', NULL, ${day + DAY}, '40', NULL, 0);
      CREATE TABLE scheduled_posts (key TEXT PRIMARY KEY, pages TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 0);
      PRAGMA user_version = 1;
    `);
    const before = db.prepare('SELECT * FROM activity_records ORDER BY id').all();
    const checkins = openCheckins(db);
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, 2);
    assert.match(db.prepare("SELECT sql FROM sqlite_schema WHERE name = 'activity_records'").get().sql, /AUTOINCREMENT/);
    assert.deepEqual(db.prepare('SELECT * FROM activity_records ORDER BY id').all(), before);
    assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
    assert.deepEqual(checkins.goals.forOwner(owner).map(goal => goal.id), [4]);
    db.exec('DELETE FROM activity_records WHERE id = 4');
    assert.equal(checkins.checkin(owner, day, '下一筆', '50').recordId, 5);
    assert.equal(checkins.removeRecord(owner, 3), '每日回報');
    assert.deepEqual(checkins.goals.forOwner(owner).map(goal => goal.id), [1]);
  } finally {
    db.close();
  }
});

test('紀錄 ID 一律顯示為 8 位數，輸入時補不補零都可以', async t => {
  assert.equal(formatId(1), '00000001');
  assert.equal(formatId(12345678), '12345678');
  assert.deepEqual(['00000001', '1', '#00000001', ' 00000042 '].map(parseId), [1, 1, 1, 42]);
  assert.deepEqual(['0', '00000000', '000000001', 'abc', '1.5', '', null].map(parseId), [null, null, null, null, null, null, null]);
  const state = openState(':memory:');
  t.after(() => state.close());
  assert.match((await invoke(state.checkins, 'remove', '1', { id: 'abc' })).content, /8 位數/);
  assert.match((await invoke(state.checkins, 'goal', '2', { action: 'done', id: 'x' })).content, /8 位數/);
});

test('早上的待辦公告最後附一則 Note，模型失敗時用備用句，/test-reminder 預覽下一次 11:00', async () => {
  const hour = 3_600_000;
  assert.equal(nextMorningAt(day + 10 * hour, day), day + 11 * hour);
  assert.equal(nextMorningAt(day + 11 * hour, day), day + DAY + 11 * hour);
  const goals = [
    { id: 1, owner: '111', title: '寫報告', due: day + 10 * hour },
    { id: 2, owner: '222', title: '修 CI', due: day + DAY },
  ];
  let seen;
  const pages = await buildMorningBoard(goals, async (task, context) => {
    assert.equal(task, '早晨待辦 Note');
    seen = context;
    return '我不會再提醒你們了。明天 11:00 見。';
  }, day + 11 * hour, ['昨天的 Note']);
  assert.deepEqual(seen, {
    open: 2,
    recentNotes: ['昨天的 Note'],
  });
  assert.match(pages[0], /^\*\*早安，大家今天的待辦｜2 件\*\*\n\n\*\*<@111>\*\*\n- #00000001 寫報告｜截止 <t:\d+:f>\n\n\*\*<@222>\*\*\n- #00000002 修 CI[^\n]*\n\n\*\*Note\*\*\n我不會再提醒你們了。明天 11:00 見。$/);
  const fallback = await buildMorningBoard(goals, async () => { throw new Error('offline'); }, day + 11 * hour);
  assert.match(fallback.at(-1), /\*\*Note\*\*\n\S/);
  for (const name of ['test-reminder', 'test-leaderboard']) {
    const command = checkinCommands.find(command => command.name === name).toJSON();
    assert.equal(command.default_member_permissions, String(PermissionFlagsBits.ManageThreads));
  }
});
