import assert from 'node:assert/strict';
import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { chatWindow, roastRequest, samplesByAuthor, selectMembers, threadContext } from '../src/chat.mjs';
import { openCodexBudget } from '../src/db/budget.mjs';
import { openState } from '../src/db/index.mjs';
import { createGitHub } from '../src/github.mjs';
import { createIssueDesk } from '../src/issues.mjs';
import { createIssueWatcher } from '../src/issue-replies.mjs';
import { instructions as instructionsPrompt } from '../src/persona/index.mjs';
import { BUDGETED_TASK, createBird, generateWithBudget, parseMentionReply } from '../src/model/bird.mjs';
import { codexLimitSnapshot, createCodexLimitsReader } from '../src/model/codex.mjs';
import { codexNotice } from '../src/persona/lines.mjs';
import { dailyMoods, pickDailyMood } from '../src/persona/moods.mjs';
import { DAY, roundAt, taipeiDayAt } from '../src/time.mjs';

test('只有被 @ 的聊天計入額度', () => {
  assert.equal(BUDGETED_TASK, '被標註聊天');
});

test('台灣時間 21:00 換輪，午夜沿用同一輪', () => {
  const start = Date.parse('2026-12-06T21:00:00+08:00');
  assert.equal(roundAt(start - 1), start - DAY);
  assert.equal(roundAt(start), start);
  assert.equal(roundAt(start + 5 * 60 * 60 * 1000), start);
  assert.equal(roundAt(start + DAY), start + DAY);
});

test('每人只取自己的近期文字，略過 bot、Webhook 和空訊息', () => {
  const message = (id, content, bot = false) => ({ author: { id, bot }, content });
  const recent = Array.from({ length: 14 }, (_, i) => message('a', `發言${i}`));
  const grouped = samplesByAuthor([
    ...recent, message('b', '參加活動'), message('c', ' '), message('d', 'bot', true),
    { ...message('e', ' webhook '), webhookId: '123' },
  ]);
  assert.deepEqual([...grouped.keys()], ['a', 'b']);
  assert.deepEqual(grouped.get('a'), recent.slice(0, 12).reverse().map(item => item.content));
  assert.deepEqual(grouped.get('b'), ['參加活動']);
});

test('SQLite 限制三次、拒絕並行覆寫，且下一輪額度獨立', t => {
  const state = openState(':memory:');
  t.after(() => state.close());
  const round = 2 * DAY;
  state.rollCall.add(round, 'a', '啾');
  state.rollCall.add(round, 'a', '重複點名');
  state.rollCall.posted(round, 'a');
  assert.equal(state.rollCall.get(round, 'a').line, '啾');
  assert.equal(state.rollCall.get(round, 'a').posted, 1);
  assert.ok(state.rollCall.saveTurn(round, 'a', '[]', { input: '收到', reply: '啾' }));
  assert.equal(state.rollCall.saveTurn(round, 'a', '[]', {}), false);
  for (let i = 0; i < 2; i++) {
    assert.ok(state.rollCall.saveTurn(round, 'a', state.rollCall.get(round, 'a').turns, {}));
  }
  assert.equal(state.rollCall.saveTurn(round, 'a', state.rollCall.get(round, 'a').turns, {}), false);
  state.rollCall.finish(round);
  assert.ok(state.rollCall.done(round));
  state.rollCall.add(round + DAY, 'a', '新的一輪');
  assert.ok(state.rollCall.saveTurn(round + DAY, 'a', '[]', {}));
});

test('OpenAI 後端送出聊天樣本並擷取台詞', async () => {
  const bird = createBird({
    backend: 'openai', key: 'test-key', model: 'test-model',
    request: async (url, options) => {
      assert.equal(url, 'https://api.openai.com/v1/responses');
      const body = JSON.parse(options.body);
      assert.equal(body.store, false);
      assert.deepEqual(JSON.parse(body.input), { task: '點名', samples: ['今天去參加活動'] });
      return Response.json({ output: [{ content: [{ type: 'output_text', text: '@all 啾！' }] }] });
    },
  });
  assert.equal(await bird('點名', { samples: ['今天去參加活動'] }), '＠all 啾！');
});

test('先保留近期前三名，再從所有曾發言者抽籤，最多點名十人', () => {
  const counts = new Map(Array.from({ length: 20 }, (_, i) => [String(i), 0]));
  counts.set('19', 4).set('18', 10).set('17', 3).set('16', 2);
  const chosen = selectMembers(counts, () => 0);
  assert.deepEqual(chosen.slice(0, 3), ['18', '19', '17']);
  assert.equal(chosen.length, 10);
  assert.equal(new Set(chosen).size, 10);
  assert.ok(chosen.includes('0'));
  assert.deepEqual(selectMembers(new Map([['a', 0], ['b', 0], ['c', 0]]), () => 0), ['a', 'b']);
});

test('同一輪儲存首次抽籤結果，且第 51 次發送無法保留額度', t => {
  const state = openState(':memory:');
  t.after(() => state.close());
  assert.equal(state.rollCall.roster(0), null);
  assert.deepEqual(state.rollCall.setRoster(0, ['a']), ['a']);
  assert.deepEqual(state.rollCall.setRoster(0, ['b']), ['a']);
  assert.equal(state.budget.remaining(0), 50);
  for (let i = 0; i < 50; i++) assert.ok(state.budget.reserve(0));
  assert.equal(state.budget.remaining(0), 0);
  assert.equal(state.budget.remaining(0) > 0, false);
  assert.equal(state.budget.reserve(0), false);
  assert.ok(state.budget.reserve(DAY));
  assert.equal(state.budget.remaining(DAY), 49);
});

test('實際標註 PUAbird 才啟用指定嗆人，去除重複標註', () => {
  const bot = '123456789012345678';
  const target = '876543210987654321';
  assert.equal(roastRequest(`<@${target}> 嗆一下`, bot), null);
  assert.deepEqual(roastRequest(`<@!${bot}> <@${target}> <@${target}> 剛那個 PR`, bot), {
    targets: [target], input: '剛那個 PR',
  });
  assert.deepEqual(roastRequest(`<@${bot}>`, bot), { targets: [], input: '' });
});

test('主動插話可以略過，指定嗆人則要產生台詞', async () => {
  const bird = createBird({ backend: 'codex', runCodex: async () => 'PASS' });
  assert.equal(await bird('主動插話', { input: '大家晚安' }), null);
  await assert.rejects(bird('被點名嗆人', {}), /略過/);
});

test('被標註的問答可以超過舊版字數，介面不顯示模式標記', async () => {
  const answer = 'Python 的 @decorator 會把函式交給裝飾器處理。' + '此處保留完整的技術解釋。'.repeat(40);
  const bird = createBird({ backend: 'codex', runCodex: async () => `ANSWER\n${answer}` });
  const line = await bird('被標註聊天', { input: '可以教我 Python decorator 嗎？' });
  assert.deepEqual(parseMentionReply(line), { banter: false, content: answer });
  assert.deepEqual(parseMentionReply('BANTER\n你還真的回來追這個梗喔。'), {
    banter: true, content: '你還真的回來追這個梗喔。',
  });
});

test('生成額度只保留給成功產生正文的請求，滿額時不呼叫模型', async t => {
  const state = openState(':memory:');
  t.after(() => state.close());
  const now = Date.parse('2026-12-07T23:59:00+08:00');
  const day = taipeiDayAt(now);
  assert.equal(await generateWithBudget(state.budget, async () => null, '主動插話', {}, now), null);
  await assert.rejects(generateWithBudget(state.budget, async () => { throw new Error('timeout'); }, '回嘴', {}, now));
  assert.equal(state.budget.remaining(day), 50);
  assert.equal(await generateWithBudget(state.budget, async () => '一段生成的內容', '榜單成員總結', {}, now), '一段生成的內容');
  assert.equal(state.budget.remaining(day), 49);
  for (let i = 0; i < 49; i++) assert.ok(state.budget.reserve(day));
  let called = false;
  assert.equal(await generateWithBudget(state.budget, async () => { called = true; }, '榜單全體總結', {}, now), null);
  assert.equal(called, false);
  assert.equal(state.budget.remaining(day + DAY), 50);
});

test('Codex 額度用完後跨午夜不補滿，收到新視窗才恢復 50 則', t => {
  const state = openState(':memory:');
  t.after(() => state.close());
  const midnight = Date.parse('2026-12-08T00:00:00+08:00');
  const resetAt = midnight + 3_600_000;
  const snapshot = { resetAt, blocked: false };
  state.codexBudget.sync(snapshot, midnight - 1);
  const before = state.codexBudget.get();
  for (let i = 0; i < 50; i++) assert.ok(state.budget.reserve(before.budget_key));
  state.codexBudget.markNotice(true);
  state.codexBudget.sync(snapshot, midnight + 1);
  assert.equal(state.budget.remaining(state.codexBudget.get().budget_key), 0);
  assert.equal(state.codexBudget.get().announced_dead, 1);
  state.codexBudget.sync({ resetAt: resetAt + 3_600_000, blocked: false }, resetAt + 1);
  const after = state.codexBudget.get();
  assert.notEqual(after.budget_key, before.budget_key);
  assert.equal(state.budget.remaining(after.budget_key), 50);
  assert.notEqual(codexNotice(true, 0, false), codexNotice(true, 2, false));
  assert.notEqual(codexNotice(false, 1, false), codexNotice(false, 3, false));
});

test('Codex 使用較早的重置時間，聊天採樣則以台灣午夜為界', () => {
  const midnight = Date.parse('2026-12-08T00:00:00+08:00');
  const primary = { usedPercent: 12, resetsAt: midnight / 1000 + 3600 };
  const secondary = { usedPercent: 100, resetsAt: midnight / 1000 + 7200 };
  assert.deepEqual(codexLimitSnapshot({ rateLimitsByLimitId: { codex: { primary, secondary } } }, midnight), {
    resetAt: midnight + 3_600_000, cleared: false, blocked: true,
  });
});

test('聊天參考只取當天；當天太少時，用當天之前最近的訊息補到下限', () => {
  const midnight = Date.parse('2026-12-08T00:00:00+08:00');
  const message = (at, text = 'hi', bot = false) => ({ createdTimestamp: at, content: text, author: { id: 'u', bot } });
  const yesterday = Array.from({ length: 30 }, (_, i) => message(midnight - (i + 1) * 60_000, `昨天 ${i}`));
  const today = [message(midnight + 60_000, '今天 1'), message(midnight + 120_000, '今天 2')];
  const noise = [message(midnight + 180_000, 'bot', true), message(midnight + 240_000, '   ')];
  const quiet = chatWindow([...yesterday, ...noise, ...today], taipeiDayAt(midnight), 5);
  assert.deepEqual(quiet.map(item => item.content), ['今天 2', '今天 1', '昨天 0', '昨天 1', '昨天 2']);
  const busyDay = Array.from({ length: 8 }, (_, i) => message(midnight + i * 60_000, `今天 ${i}`));
  const busy = chatWindow([...yesterday, ...busyDay], taipeiDayAt(midnight), 5);
  assert.equal(busy.length, 8);
  assert(busy.every(item => item.createdTimestamp >= midnight));
});

test('點名名單來自資料庫的發言紀錄：近三天活躍度加上所有曾發言者', t => {
  const state = openState(':memory:');
  t.after(() => state.close());
  const round = roundAt(Date.parse('2026-12-08T21:30:00+08:00'));
  const at = days => round - days * DAY;
  for (let i = 0; i < 3; i++) state.rollCall.recordSpeaker('active', at(0));
  state.rollCall.recordSpeaker('active', at(2));
  state.rollCall.recordSpeaker('twice', at(1));
  state.rollCall.recordSpeaker('twice', at(1));
  state.rollCall.recordSpeaker('old', at(3));
  state.rollCall.recordSpeaker('old', at(30));
  assert.deepEqual(state.rollCall.speakerCounts(round), new Map([['active', 4], ['old', 0], ['twice', 2]]));
  assert.deepEqual(selectMembers(state.rollCall.speakerCounts(round), () => 0), ['active', 'twice', 'old']);
});

test('休息與復活通知不扣聊天額度，重啟後重送同一句，舊版的欠額度欄位會移除', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE message_budget (round INTEGER PRIMARY KEY, used INTEGER NOT NULL);
    CREATE TABLE codex_budget (
      id INTEGER PRIMARY KEY, budget_key INTEGER NOT NULL, reset_at INTEGER NOT NULL,
      blocked INTEGER NOT NULL, announced_dead INTEGER NOT NULL, notices INTEGER NOT NULL
    );
    INSERT INTO codex_budget VALUES (1, 1, 10000, 0, 0, 0);
    INSERT INTO message_budget VALUES (100, 50), (1, 1);
    ALTER TABLE codex_budget ADD COLUMN notice_debt INTEGER NOT NULL DEFAULT 1;
  `);
  const budget = openCodexBudget(db, 50, 100);
  const used = key => db.prepare('SELECT used FROM message_budget WHERE round = ?').get(key)?.used;
  assert.equal(budget.get().reply_limit, 50);
  assert.equal('notice_debt' in budget.get(), false);
  assert.equal(used(1), 50);
  assert.equal(budget.prepareNotice('下線了'), '下線了');
  const afterRestart = openCodexBudget(db, 50, 100);
  assert.equal(afterRestart.prepareNotice('這句不應重送'), '下線了');
  assert.equal(used(1), 50);
  afterRestart.markNotice(true);
  afterRestart.sync({ resetAt: 20_000, blocked: false }, 10_001);
  const { budget_key } = afterRestart.get();
  assert.equal(used(budget_key), undefined);
  assert.equal(afterRestart.prepareNotice('我回來了'), '我回來了');
  afterRestart.markNotice(false);
  assert.equal(used(budget_key), undefined);
});

test('Codex App Server 用標準輸入握手並讀取額度', async t => {
  const cwd = mkdtempSync(join(tmpdir(), 'puabird-codex-status-'));
  const bin = join(cwd, 'fixture.mjs');
  const resetsAt = Math.floor(Date.now() / 1000) + 3600;
  t.after(async () => {
    unlinkSync(bin);
    for (let attempt = 0; ; attempt++) {
      try {
        rmdirSync(cwd);
        break;
      } catch (error) {
        if (error.code !== 'EBUSY' || attempt >= 10) throw error;
        await delay(20);
      }
    }
  });
  writeFileSync(bin, `
    import assert from 'node:assert/strict';
    import { createInterface } from 'node:readline';
    assert.equal(process.env.DISCORD_TOKEN, undefined);
    let initialized = false;
    for await (const line of createInterface({ input: process.stdin })) {
      const request = JSON.parse(line);
      if (request.method === 'initialize') console.log(JSON.stringify({ id: request.id, result: {} }));
      if (request.method === 'initialized') initialized = true;
      if (request.method === 'account/rateLimits/read') {
        assert(initialized);
        console.log(JSON.stringify({ id: request.id, result: { rateLimits: {
          primary: { usedPercent: 20, resetsAt: ${resetsAt} },
        } } }));
        break;
      }
    }
  `, 'utf8');
  const read = createCodexLimitsReader({ bin, cwd, env: { ...process.env, DISCORD_TOKEN: 'test' } });
  assert.deepEqual(await read(), { resetAt: resetsAt * 1000, cleared: false, blocked: false });
});

test('台灣午夜重置公開訊息額度，但保留同一輪回嘴', () => {
  const midnight = Date.parse('2026-12-07T00:00:00+08:00');
  assert.equal(taipeiDayAt(midnight - 1), midnight - DAY);
  assert.equal(taipeiDayAt(midnight), midnight);
  assert.equal(roundAt(midnight - 1), roundAt(midnight));
});

test('沒有當事人樣本時也會依 thread 內容現寫，模型故障會回報', async () => {
  const thread = threadContext([
    { author: { id: 'other' }, content: '今晚又在等 build' },
    { author: { id: 'bot', bot: true }, content: '舊點名' },
  ], 'target');
  assert.deepEqual(thread, [{ speaker: '成員 1', text: '今晚又在等 build' }]);
  const bird = createBird({ backend: 'codex', runCodex: async prompt => {
    assert.match(prompt, /"samples":\[\]/);
    assert.match(prompt, /今晚又在等 build/);
    return '趁 build 還在跑先開個 issue 會怎樣';
  } });
  assert.equal(await bird('點名', { samples: [], thread }), '趁 build 還在跑先開個 issue 會怎樣');
  const broken = createBird({ backend: 'codex', runCodex: async () => { throw new Error('offline'); } });
  await assert.rejects(broken('點名', { samples: [], thread }), /offline/);
});

test('每日回報接話的口氣依權重抽：多數不爽地誇，其次情勒，偶爾反問或嗆', () => {
  const total = dailyMoods.reduce((sum, { weight }) => sum + weight, 0);
  const counts = {};
  for (let roll = 0; roll < total; roll++) {
    const mood = pickDailyMood(() => roll);
    counts[mood] = (counts[mood] ?? 0) + 1;
  }
  assert.deepEqual(counts, { 不爽地誇: 6, 情勒: 2, 反問: 1, 嗆: 1 });
});

test('回覆用了禁用詞就重寫一次，重寫還是有就交給備用句', async () => {
  const prompts = [];
  const answers = ['你今天真的做順了', '你今天真的很會'];
  const bird = createBird({ backend: 'codex', runCodex: async prompt => { prompts.push(prompt); return answers.shift(); } });
  assert.equal(await bird('每日回報接話', { note: '修好登入' }), '你今天真的很會');
  assert.equal(prompts.length, 2);
  assert.match(prompts[1], /上一版回覆用了不能用的詞：順了/);
  const stubborn = createBird({ backend: 'codex', runCodex: async () => '嘖，又對齊了' });
  await assert.rejects(stubborn('每日回報接話', { note: '修好登入' }), /禁用詞：對齊、嘖/);
  assert.match(instructionsText(), /「跟上」「對齊」「順了」「收掉」/);
});

function instructionsText() {
  return instructionsPrompt;
}

test('GitHub：沒有 token 就不啟用，有 token 時用它查出自己的帳號', async () => {
  assert.equal(createGitHub(undefined), null);
  let seen;
  const github = createGitHub('ghp_test', async (url, options) => {
    seen = { url, auth: options.headers.Authorization };
    return { ok: true, json: async () => ({ login: 'puabird-test' }) };
  });
  assert.equal(await github.login(), 'puabird-test');
  assert.deepEqual(seen, { url: 'https://api.github.com/user', auth: 'Bearer ghp_test' });
  const broken = createGitHub('bad', async () => ({ ok: false, status: 401 }));
  await assert.rejects(broken.login(), /401/);
});

test('開 issue：先預覽，只有提出的人能按，建立後回傳網址，每人每天最多 3 則', async () => {
  const created = [];
  const github = {
    createIssue: async (repo, title, body) => {
      created.push({ repo, title, body });
      return `https://github.com/${repo}/issues/${created.length}`;
    },
  };
  let time = 1_000;
  const desk = createIssueDesk({ github, repo: 'owner/repo', today: () => 0, now: () => time });
  assert.equal(desk.enabled, true);
  const { key, message } = desk.propose('111', '測試 issue', '第一行\n第二行');
  assert.match(message.content, /owner\/repo/);
  assert.match(message.content, /> 第一行\n> 第二行/);
  assert.deepEqual(message.components[0].toJSON().components.map(button => button.custom_id),
    [`bird:issue:create:${key}`, `bird:issue:cancel:${key}`]);
  assert.match((await desk.press(key, 'create', '222')).error, /只有提出/);
  assert.deepEqual(await desk.press(key, 'create', '111'),
    { url: 'https://github.com/owner/repo/issues/1', title: '測試 issue' });
  assert.match(created[0].body, /^第一行\n第二行\n\n---\n從 Discord 透過 PUAbird 建立。$/);
  assert.match((await desk.press(key, 'create', '111')).error, /過期或處理過/);
  const cancelled = desk.propose('111', '不要了');
  assert.deepEqual(await desk.press(cancelled.key, 'cancel', '111'), { cancelled: true });
  const late = desk.propose('111', '太晚');
  time += 11 * 60_000;
  assert.match((await desk.press(late.key, 'create', '111')).error, /過期/);
  for (const title of ['二', '三']) {
    const proposal = desk.propose('111', title);
    await desk.press(proposal.key, 'create', '111');
  }
  assert.match(desk.propose('111', '第四則').error, /3 則/);
  assert.equal(createIssueDesk({ github: null, repo: 'owner/repo', today: () => 0 }).enabled, false);
});

test('GitHub：用 token 對指定 repo 開 issue', async () => {
  let seen;
  const github = createGitHub('ghp_test', async (url, options) => {
    seen = { url, method: options.method, body: JSON.parse(options.body) };
    return { ok: true, json: async () => ({ html_url: 'https://github.com/o/r/issues/7' }) };
  });
  assert.equal(await github.createIssue('o/r', '標題', '內容'), 'https://github.com/o/r/issues/7');
  assert.deepEqual(seen, { url: 'https://api.github.com/repos/o/r/issues', method: 'POST', body: { title: '標題', body: '內容' } });
});

test('GitHub 留言：只回 PUAbird 自己開的 issue，跳過自己和 bot，每個 issue 每天最多 5 則', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'puabird-issues-'));
  const statePath = join(dir, 'state.json');
  const at = minute => new Date(Date.UTC(2026, 11, 7, 8, minute)).toISOString();
  const comment = (id, login, issue, minute, extra = {}) => ({
    id, user: { login, type: 'User' }, issue_url: `https://api.github.com/repos/o/r/issues/${issue}`,
    created_at: at(minute), updated_at: at(minute), body: `留言 ${id}`, author_association: 'OWNER', ...extra,
  });
  let comments = [
    comment(1, 'owner', 1, 10),
    comment(2, 'stranger', 1, 11, { author_association: 'NONE' }),
    comment(3, 'puabird', 1, 12),
    comment(4, 'dependabot', 1, 13, { user: { login: 'dependabot', type: 'Bot' } }),
    comment(5, 'owner', 2, 14),
  ];
  const posted = [];
  const contexts = [];
  const notices = [];
  const github = {
    login: async () => 'puabird',
    commentsSince: async (_, since, etag) => (etag === 'same'
      ? { items: null, etag }
      : { items: comments.filter(item => item.updated_at >= since), etag: 'same' }),
    issuesSince: async () => ({ items: [], etag: 'none' }),
    issue: async (_, number) => ({ title: `問題 ${number}`, body: '內文', user: { login: number === 1 ? 'puabird' : 'owner' } }),
    issueComments: async () => comments,
    comment: async (_, number, body) => {
      posted.push({ number, body });
      return `https://github.com/o/r/issues/${number}#c${posted.length}`;
    },
  };
  const watch = createIssueWatcher({
    github, repo: 'o/r', statePath, today: () => 0, now: () => Date.parse(at(0)),
    bird: async (task, context) => {
      assert.equal(task, 'GitHub issue 回覆');
      contexts.push(context);
      return `解法 ${contexts.length}`;
    },
    notify: async notice => notices.push(notice),
  });
  await watch();
  assert.deepEqual(posted.map(item => item.body), ['@owner 解法 1', '@stranger 解法 2']);
  assert.deepEqual(contexts.map(context => context.trusted), [true, false]);
  assert.deepEqual(contexts[1].comments.map(item => item.author), ['owner']);
  assert.deepEqual(notices.map(notice => notice.commenter), ['owner', 'stranger']);
  await watch();
  assert.equal(posted.length, 2, 'unchanged list (304) answers nothing');
  comments = Array.from({ length: 6 }, (_, index) => comment(10 + index, 'owner', 1, 20 + index));
  const again = createIssueWatcher({
    github: { ...github, commentsSince: async () => ({ items: comments, etag: 'x' }) },
    repo: 'o/r', statePath, today: () => 0, now: () => Date.parse(at(0)),
    bird: async () => '再修一下',
  });
  await again();
  assert.equal(posted.length, 2 + 5);
  unlinkSync(statePath);
  rmdirSync(dir);
});

test('GitHub 回覆可以比較長，程式碼區塊裡的 @ 保留，其他 @ 不會標到人', async () => {
  const answer = '可能是 decorator 寫錯，@someone 你看一下：\n```python\n@app.route("/")\ndef home(): ...\n```';
  const bird = createBird({ backend: 'codex', runCodex: async () => answer });
  const line = await bird('GitHub issue 回覆', {});
  assert.match(line, /＠someone/);
  assert.match(line, /```python\n@app\.route/);
});

test('GitHub 標註：別人的 issue／PR 裡標到 PUAbird 才回，PR 內文標它時會附上 diff', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'puabird-mentions-'));
  const statePath = join(dir, 'state.json');
  const at = minute => new Date(Date.UTC(2026, 11, 7, 8, minute)).toISOString();
  const user = login => ({ login, type: 'User' });
  const comments = [
    { id: 1, user: user('owner'), issue_url: 'https://api.github.com/repos/o/r/issues/3', body: '沒標任何人',
      created_at: at(10), updated_at: at(10), author_association: 'OWNER' },
    { id: 2, user: user('owner'), issue_url: 'https://api.github.com/repos/o/r/issues/3', body: '@PUAbird-Ops 幫看一下',
      created_at: at(11), updated_at: at(11), author_association: 'OWNER' },
    { id: 3, user: user('owner'), issue_url: 'https://api.github.com/repos/o/r/issues/3', body: 'email a@puabird-ops.dev 不算',
      created_at: at(12), updated_at: at(12), author_association: 'OWNER' },
  ];
  const pull = { id: 900, number: 4, title: '修登入', body: '請 @puabird-ops review', user: user('friend'),
    author_association: 'COLLABORATOR', created_at: at(13), updated_at: at(13), pull_request: {} };
  const contexts = [];
  const posted = [];
  const notices = [];
  const watch = createIssueWatcher({
    github: {
      login: async () => 'puabird-ops',
      commentsSince: async () => ({ items: comments, etag: 'a' }),
      issuesSince: async () => ({ items: [pull], etag: 'b' }),
      issue: async (_, number) => ({ number, title: '別人的 issue', body: '', user: user('owner') }),
      issueComments: async () => [],
      pullDiff: async () => 'diff --git a/src/login.mjs b/src/login.mjs\n+bug',
      comment: async (_, number, body) => {
        posted.push({ number, body });
        return `https://github.com/o/r/issues/${number}`;
      },
    },
    repo: 'o/r', statePath, today: () => 0, now: () => Date.parse(at(0)),
    bird: async (_, context) => {
      contexts.push(context);
      return '看過了';
    },
    notify: async notice => notices.push(notice),
  });
  await watch();
  assert.deepEqual(posted, [{ number: 3, body: '@owner 看過了' }, { number: 4, body: '@friend 看過了' }]);
  assert.equal(contexts[0].kind, 'issue');
  assert.equal(contexts[0].ownIssue, false);
  assert.equal(contexts[1].kind, 'pull request');
  assert.match(contexts[1].diff, /src\/login\.mjs/);
  assert.equal(contexts[1].trusted, true);
  assert.deepEqual(notices.map(notice => [notice.reason, notice.pullRequest]), [['mention', false], ['mention', true]]);
  unlinkSync(statePath);
  rmdirSync(dir);
});
