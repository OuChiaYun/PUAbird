import assert from 'node:assert/strict';
import test from 'node:test';
import { MessageFlags } from 'discord.js';
import { handleCheckinCommand } from '../src/commands.mjs';
import { openState } from '../src/db/index.mjs';
import { commandContext, commandInstructions, looksLikeCommand, messageInteraction, parseCommand, ruleCommand, slashCommand } from '../src/intent.mjs';
import { createBird } from '../src/model/bird.mjs';
import { taipeiDayAt } from '../src/time.mjs';

const day = taipeiDayAt(Date.parse('2026-12-07T21:00:00+08:00'));
const owner = '111';

test('只有提到紀錄、待辦這類字的 @ 才去判斷指令', () => {
  assert.ok(looksLikeCommand('記錄'));
  assert.ok(looksLikeCommand('幫我新增待辦 寫報告'));
  assert.ok(looksLikeCommand('額度還剩多少'));
  assert.equal(looksLikeCommand('你今天好吵'), false);
});

test('模型的 JSON 只接受已知指令和欄位，缺必要欄位就當聊天', () => {
  assert.deepEqual(parseCommand('{"command":"my-summary"}'), { command: 'my-summary' });
  assert.deepEqual(parseCommand('好的\n{"command":"goal-add","title":" 寫報告 ","deadline":"21:00","extra":"x"}'),
    { command: 'goal-add', title: '寫報告', deadline: '21:00' });
  assert.deepEqual(parseCommand('{"command":"daily","note":"修好登入","goal":7}'), { command: 'daily', note: '修好登入' });
  assert.equal(parseCommand('{"command":"none"}'), null);
  assert.equal(parseCommand('{"command":"daily"}'), null);
  assert.equal(parseCommand('{"command":"leave"}'), null);
  assert.equal(parseCommand('{"command":"remove"}'), null);
  assert.equal(parseCommand('不是 JSON'), null);
  assert.equal(parseCommand('{壞掉'), null);
  assert.equal(parseCommand(`{"command":"daily","note":"${'字'.repeat(300)}"}`).note.length, 250);
});

test('模型不能用時，只用規則處理不會改資料的查詢', () => {
  assert.deepEqual(ruleCommand('記錄'), { command: 'my-summary' });
  assert.deepEqual(ruleCommand('我今天的紀錄給我看'), { command: 'my-summary' });
  assert.deepEqual(ruleCommand('榜單'), { command: 'leaderboard' });
  assert.deepEqual(ruleCommand('額度'), { command: 'budget' });
  assert.deepEqual(ruleCommand('有哪些指令'), { command: 'bird-help' });
  assert.equal(ruleCommand('幫我新增待辦 寫報告'), null);
  assert.deepEqual(slashCommand({ command: 'goal-done', id: '3' }), { commandName: 'goal', options: { id: '3', subcommand: 'done' } });
});

test('判斷指令用自己的指示，不套 PUAbird 人設', async () => {
  let prompt;
  const bird = createBird({ backend: 'codex', runCodex: async text => { prompt = text; return '{"command":"leaderboard"}'; } });
  assert.deepEqual(await bird.command({ input: '榜單' }), { command: 'leaderboard' });
  assert.match(prompt, /^你幫 Discord bot 判斷/);
  assert.doesNotMatch(prompt, /嘴很壞/);
});

test('@ 訊息照斜線指令執行，私下的回覆改成在串裡回覆', async t => {
  const state = openState(':memory:');
  t.after(() => state.close());
  const { checkins } = state;
  const replies = [];
  let next = 1000;
  const message = () => ({
    id: String(next++),
    author: { id: owner },
    channel: { sendTyping: async () => {} },
    createdTimestamp: day + 10 * 3_600_000,
    member: null,
    reply: async payload => { replies.push(payload); },
  });
  const run = async (command, birdReply) => {
    const { commandName, options } = slashCommand(command);
    await handleCheckinCommand(messageInteraction(message(), commandName, options), checkins, day, birdReply);
    return replies.at(-1);
  };

  await checkins.checkin(owner, day, '先登記一下', 'seed');
  const added = await run({ command: 'goal-add', title: '寫報告' }, async () => '報告寫得出來我請你喝飲料。');
  assert.match(added.content, /^\*\*<@111> 新增待辦\*\*\n> 寫報告\n-# ID 00000002｜截止 <t:\d+:f>\n\n報告寫得出來/);
  assert.deepEqual(added.allowedMentions, { parse: [], repliedUser: false });

  const context = commandContext('把寫報告完成', checkins, owner, day, day + 10 * 3_600_000);
  assert.deepEqual(context.goals, [{ id: '00000002', title: '寫報告', due: '2026-12-07 22:00' }]);
  assert.deepEqual(context.records, [{ id: '00000001', note: '先登記一下' }]);
  assert.equal(context.now, '2026-12-07 10:00');

  const done = await run({ command: 'goal-done', id: '00000002' });
  assert.match(done.content, /完成待辦 #00000002/);
  assert.deepEqual(checkins.goals.forOwner(owner), []);

  const summary = await run({ command: 'my-summary' });
  assert.match(summary.content, /#00000003 寫報告/);
  assert.equal(summary.flags, MessageFlags.SuppressEmbeds);
  assert.match((await run({ command: 'remove', id: '00000003' })).content, /已移除每日回報 #00000003/);
});

test('@PUAbird 要開 issue 時解析出標題和內容，沒有標題就當聊天', () => {
  assert.ok(looksLikeCommand('幫我到 GitHub 開一個 issue'));
  assert.deepEqual(parseCommand('{"command":"issue","title":"登入頁壞了","body":"按下登入沒反應"}'),
    { command: 'issue', title: '登入頁壞了', body: '按下登入沒反應' });
  assert.equal(parseCommand('{"command":"issue","body":"沒有標題"}'), null);
  assert.match(commandInstructions, /"command":"issue"/);
});
