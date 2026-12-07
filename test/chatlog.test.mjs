import assert from 'node:assert/strict';
import test from 'node:test';
import { openState } from '../src/db/index.mjs';
import { DAY, taipeiDayAt } from '../src/time.mjs';

const day = taipeiDayAt(Date.parse('2026-12-07T21:00:00+08:00'));
const at = minutes => day + minutes * 60_000;
const bot = '999';

test('記下當事人今天跟 PUAbird 的對話和其他發言，正在回覆的那則不重複給模型', t => {
  const state = openState(':memory:');
  t.after(() => state.close());
  const { chat } = state;
  chat.record({ id: '1', authorId: 'a', day, at: at(1), content: '今天要把登入修好' });
  chat.record({ id: '2', authorId: 'a', day, at: at(2), content: '@PUAbird 你覺得我修得完嗎', toBird: true });
  chat.recordBird({ id: '3', botId: bot, day, at: at(3), content: '修得完，前提是你先關掉 YouTube', replyTo: '2' });
  chat.record({ id: '4', authorId: 'b', day, at: at(4), content: '別人的話' });
  chat.record({ id: '5', authorId: 'a', day, at: at(5), content: '@PUAbird 我修好了', toBird: true });
  chat.record({ id: '6', authorId: 'a', day, at: at(6), content: '   ' });
  assert.deepEqual(chat.about('a', day), {
    withBird: [
      { said: '@PUAbird 你覺得我修得完嗎', bird: '修得完，前提是你先關掉 YouTube' },
      { said: '@PUAbird 我修好了', bird: null },
    ],
    ownMessages: ['今天要把登入修好'],
  });
  assert.deepEqual(chat.about('a', day, '5').withBird.map(item => item.said), ['@PUAbird 你覺得我修得完嗎']);
  assert.deepEqual(chat.about('b', day), { withBird: [], ownMessages: ['別人的話'] });
});

test('只保留當天：午夜後清掉前一天，Discord 刪除或編輯訊息時同步', t => {
  const state = openState(':memory:');
  t.after(() => state.close());
  const { chat } = state;
  chat.record({ id: 'old', authorId: 'a', day: day - DAY, at: at(-60), content: '昨天的話' });
  chat.record({ id: '1', authorId: 'a', day, at: at(1), content: '@PUAbird 嗆我', toBird: true });
  chat.recordBird({ id: '2', botId: bot, day, at: at(2), content: '好喔', replyTo: '1' });
  chat.record({ id: '3', authorId: 'a', day, at: at(3), content: '打錯字' });
  assert.equal(chat.purgeBefore(day), 1);
  assert.deepEqual(chat.about('a', day - DAY), { withBird: [], ownMessages: [] });
  chat.edit('3', '改好了');
  assert.deepEqual(chat.about('a', day).ownMessages, ['改好了']);
  chat.remove('1');
  assert.deepEqual(chat.about('a', day).withBird, []);
  chat.record({ id: '4', authorId: 'a', day, at: at(4), content: '@PUAbird 再來', toBird: true });
  assert.deepEqual(chat.about('a', day).withBird, [{ said: '@PUAbird 再來', bird: null }]);
});
