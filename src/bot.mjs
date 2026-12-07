// Entry point: connects to Discord, routes events and runs the timers. The database lives in
// db/, PUAbird's character and fixed lines in persona/, model calls in model/.
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, Client, Events, escapeMarkdown,
  GatewayIntentBits, MessageFlags, MessageType, ModalBuilder, Partials, TextInputBuilder, TextInputStyle,
} from 'discord.js';
import { chatWindow, roastRequest, selectMembers, threadContext } from './chat.mjs';
import { canManageLeaderboard, checkinCommands, handleCheckinCommand } from './commands.mjs';
import { backend, channelIds, codexBin, githubRepo, githubToken, key, model, token } from './config.mjs';
import { MESSAGE_LIMIT } from './db/budget.mjs';
import { openState } from './db/index.mjs';
import { LIMIT } from './db/rollcall.mjs';
import { createGitHub } from './github.mjs';
import { createIssueWatcher } from './issue-replies.mjs';
import { createIssueDesk } from './issues.mjs';
import { buildMorningBoard, goalBoard, morningGoalTime, nextMorningAt } from './goals.mjs';
import { commandContext, looksLikeCommand, messageInteraction, ruleCommand, slashCommand } from './intent.mjs';
import { buildDailyLeaderboard, noteOf, scheduledLeaderboardDay } from './leaderboard.mjs';
import { BUDGETED_TASK, createBird, generateWithBudget, parseMentionReply } from './model/bird.mjs';
import { createCodexLimitsReader, createCodexRunner } from './model/codex.mjs';
import { selfDescription } from './persona/character.mjs';
import { pickDailyMood } from './persona/moods.mjs';
import { blockedNotice, codexNotice } from './persona/lines.mjs';
import { DAY, roundAt, taipeiDayAt } from './time.mjs';

mkdirSync('data', { recursive: true });
const threads = new Map([...new Set(channelIds)].map(channelId => [channelId, {
  state: openState(`data/${channelId}.sqlite`),
  pending: new Set(),
  manualRoasts: new Set(),
  // PUAbird's latest /daily and /goal replies, so the next one avoids their patterns.
  recentQuips: [],
  running: false,
  goalsRunning: false,
  scanning: false,
  nextScanAt: 0,
}]));
const bird = createBird({ backend, key, model,
  runCodex: backend === 'codex' ? createCodexRunner({ bin: codexBin }) : undefined,
});
const replyBackend = {
  codex: 'Codex CLI，使用 ChatGPT 登入。',
  openai: 'OpenAI Responses API。',
}[backend];
const readCodexLimits = backend === 'codex' ? createCodexLimitsReader({ bin: codexBin }) : null;
const activeCodexGenerations = new Map();
const github = createGitHub(githubToken);
const issues = createIssueDesk({ github, repo: githubRepo, today: () => taipeiDayAt() });

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  // Delete and edit events also arrive for messages sent before the bot started.
  partials: [Partials.Message],
});
const noMentions = { parse: [] };
const retryWindow = 60 * 60 * 1000;
const minute = 60_000;

// The budget counts only @PUAbird chat (BUDGETED_TASK). `blocked` means the Codex account itself is
// out of quota, so no model call can succeed and every feature falls back to fixed text.
function modelBudget(state, now = Date.now()) {
  const codex = readCodexLimits ? state.codexBudget.get() : null;
  const key = codex?.budget_key ?? taipeiDayAt(now);
  const limit = codex?.reply_limit ?? MESSAGE_LIMIT;
  const blocked = Boolean(codex?.blocked);
  const remaining = blocked ? 0 : state.budget.remaining(key, limit);
  const chat = codex?.announced_dead ? 0 : remaining;
  return { codex, key, limit, blocked, remaining, chat };
}

async function generateReply(state, task, context) {
  const now = Date.now();
  const { blocked, chat, key, limit } = modelBudget(state, now);
  if (blocked) return null;
  if (task !== BUDGETED_TASK) return bird(task, context);
  if (!chat) return null;
  if (!readCodexLimits) return generateWithBudget(state.budget, bird, task, context, now, key, limit);
  activeCodexGenerations.set(state, (activeCodexGenerations.get(state) ?? 0) + 1);
  try {
    return await generateWithBudget(state.budget, bird, task, context, now, key, limit);
  } finally {
    const count = activeCodexGenerations.get(state) - 1;
    if (count) activeCodexGenerations.set(state, count);
    else activeCodexGenerations.delete(state);
  }
}

async function notifyCodexStatus() {
  for (const [channelId, { state }] of threads) {
    const { codex, remaining } = modelBudget(state);
    const dead = codex.notice_text ? !codex.announced_dead : remaining === 0;
    if ((!codex.notice_text && dead === Boolean(codex.announced_dead)) || (dead && activeCodexGenerations.has(state))) continue;
    try {
      const channel = await client.channels.fetch(channelId);
      const current = modelBudget(state);
      if (!channel?.isThread() || (!codex.notice_text && dead !== (current.remaining === 0)) ||
        (dead && activeCodexGenerations.has(state))) continue;
      const nonce = createHash('sha256').update(`codex-notice:${channelId}:${codex.notices}`).digest('hex').slice(0, 24);
      let content = codex.notice_text;
      if (!content) {
        const fallback = codexNotice(dead, codex.notices, codex.blocked);
        const line = codex.blocked ? null : await bird(dead ? '額度死亡通知' : '額度復活通知', {
          limit: codex.reply_limit, previousNotices: codex.notices,
        }).catch(() => null);
        content = state.codexBudget.prepareNotice(line || fallback);
      }
      await channel.send({
        content,
        allowedMentions: noMentions, nonce, enforceNonce: true,
      });
      state.codexBudget.markNotice(dead);
    } catch (error) {
      console.error(`討論串 ${channelId} 無法發送 Codex 額度通知`, error.code ?? error.message);
    }
  }
}

let nextCodexCheck = 0;
let checkingCodex = false;
async function monitorCodexBudget() {
  if (checkingCodex || !client.isReady()) return;
  checkingCodex = true;
  try {
    await notifyCodexStatus();
    if (Date.now() >= nextCodexCheck) {
      nextCodexCheck = Date.now() + minute;
      try {
        const snapshot = await readCodexLimits();
        for (const { state } of threads.values()) state.codexBudget.sync(snapshot);
      } catch (error) {
        console.error('無法查詢 Codex 額度，沿用上一次狀態', error.message);
      }
      await notifyCodexStatus();
    }
  } finally {
    checkingCodex = false;
  }
}

// Recent member messages for the model: today's, or the latest earlier ones when today is quiet.
// The model reads at most 24 of them, so one page of 50 is enough.
async function recentMessages(channel, before) {
  const page = await channel.messages.fetch({ limit: 50, cache: false, ...(before ? { before } : {}) });
  return [...page.values()];
}

// Today's material about one member for the model: their exchanges with the bird, their other
// messages and their /daily reports. Only today is stored, see chatlog.mjs.
function aboutMember(state, userId, now, exclude) {
  const day = taipeiDayAt(now);
  return {
    ...state.chat.about(userId, day, exclude),
    reports: state.checkins.completions(day, userId).map(row => row.note).filter(Boolean),
  };
}

function recordBirdReply(state, sent, replyTo, content) {
  state.chat.recordBird({
    id: sent.id, botId: client.user.id, day: taipeiDayAt(sent.createdTimestamp),
    at: sent.createdTimestamp, content, replyTo,
  });
}

async function chatContext(channel, now, before) {
  return chatWindow(await recentMessages(channel, before), taipeiDayAt(now));
}

function replyButton(round, userId) {
  return new ActionRowBuilder().addComponents(new ButtonBuilder()
    .setCustomId(`bird:reply:${round}:${userId}`).setLabel('回嘴').setStyle(ButtonStyle.Primary));
}

async function rollCall(channelId, thread) {
  const { state } = thread;
  const now = Date.now();
  if (thread.running || !client.isReady()) return;
  if (state.checkins.tracking()) {
    const day = scheduledLeaderboardDay(now, taipeiDayAt(now), state.checkins.leaderboardTime());
    if (day !== null) await publishLeaderboard(channelId, thread, day);
    return;
  }
  const round = roundAt(now);
  if (now - round >= retryWindow || state.rollCall.done(round)) return;
  thread.running = true;
  try {
    const channel = await client.channels.fetch(channelId);
    if (!channel?.isThread()) throw new Error('請指定 Discord thread 的 ID');
    // Members come from speaker_activity in SQLite. Discord is read only for the latest chat,
    // up to the 21:00 boundary even on a retry.
    const participants = state.rollCall.roster(round) ?? state.rollCall.setRoster(round, selectMembers(state.rollCall.speakerCounts(round)));
    const context = await chatContext(channel, now, (BigInt(round - 1420070400000) << 22n).toString());
    let failures = 0;
    for (const userId of participants) {
      if (roundAt() !== round) return;
      try {
        let call = state.rollCall.get(round, userId);
        if (call?.posted) continue;
        if (!call) {
          const line = await generateReply(state, '點名', {
            target: aboutMember(state, userId, now),
            thread: threadContext(context, userId),
            recentOpenings: state.rollCall.recentOpenings(round),
          });
          if (!line) return;
          state.rollCall.add(round, userId, line);
          call = state.rollCall.get(round, userId);
        }
        const nonce = createHash('sha256').update(`${channelId}:${round}:${userId}`).digest('hex').slice(0, 24);
        if (roundAt() !== round) return;
        await channel.send({
          content: `<@${userId}> ${call.line}`,
          components: [replyButton(round, userId)],
          allowedMentions: { parse: [], users: [userId] },
          nonce,
          enforceNonce: true,
        });
        state.rollCall.posted(round, userId);
      } catch (error) {
        failures++;
        console.error(`討論串 ${channelId} 有一則點名稍後重試`, error.code ?? error.message);
      }
    }
    if (!failures) {
      state.rollCall.finish(round);
      state.budget.prune(round - DAY);
      console.log(`討論串 ${channelId} 點名完成，共 ${participants.length} 人`);
    }
  } catch (error) {
    console.error(`討論串 ${channelId} 晚點名失敗，稍後重試`, error.code ?? error.message);
  } finally {
    thread.running = false;
  }
}

async function publishLeaderboard(channelId, thread, day) {
  const { state } = thread;
  const { posts } = state.checkins;
  const key = `leaderboard:${day}`;
  let run = posts.get(key);
  if (run && run.sent >= run.pages.length) return;
  thread.running = true;
  try {
    const channel = await client.channels.fetch(channelId);
    if (!channel?.isThread()) throw new Error('請指定 Discord thread 的 ID');
    if (!run) {
      const date = new Date(day + 8 * 3_600_000).toISOString().slice(0, 10);
      const pages = await buildDailyLeaderboard(state.checkins.leaderboardRows(day),
        (task, context) => generateReply(state, task, context), `${date} 完成榜單`, state.checkins.goals.list(),
        recentNotes(state));
      pages.push(...goalBoard(state.checkins.goals.list(), '今晚還沒完成的待辦', Date.now()));
      posts.save(key, pages);
      run = posts.get(key);
    }
    for (let index = run.sent; index < run.pages.length; index++) {
      const nonce = createHash('sha256').update(`leaderboard:${channelId}:${day}:${index}`).digest('hex').slice(0, 24);
      await channel.send({
        content: run.pages[index], nonce, enforceNonce: true,
        allowedMentions: noMentions, flags: MessageFlags.SuppressEmbeds,
      });
      posts.advance(key, index + 1);
    }
  } catch (error) {
    console.error(`討論串 ${channelId} 每日榜單發送失敗，稍後重試`, error.code ?? error.message);
  } finally {
    thread.running = false;
  }
}

// The Notes of the last week of evening boards.
function recentNotes(state) {
  return state.checkins.posts.latest('leaderboard', 7).map(noteOf).filter(Boolean);
}

// The Notes of the last week of morning boards.
function recentMorningNotes(state) {
  return state.checkins.posts.latest('morning', 7).map(noteOf).filter(Boolean);
}

// Every day at 11:00 Taipei time, posts everyone's open goals and a Note, and mentions the owners.
async function publishGoalAnnouncements(channelId, thread) {
  if (thread.goalsRunning || !client.isReady() || !thread.state.checkins.tracking()) return;
  const now = Date.now();
  const { goals, posts } = thread.state.checkins;
  const morningDay = scheduledLeaderboardDay(now, taipeiDayAt(now), morningGoalTime);
  if (morningDay === null) return;
  const key = `morning:${morningDay}`;
  const run = posts.get(key);
  if (run && run.sent >= run.pages.length) return;
  thread.goalsRunning = true;
  try {
    const channel = await client.channels.fetch(channelId);
    if (!channel?.isThread()) return;
    if (!run) {
      const open = goals.list();
      // No open goals: save an empty run so the day counts as done without posting.
      posts.save(key, open.length
        ? await buildMorningBoard(open, (task, context) => generateReply(thread.state, task, context), Date.now(),
          recentMorningNotes(thread.state))
        : []);
    }
    const { pages, sent } = posts.get(key);
    for (let index = sent; index < pages.length; index++) {
      const users = [...new Set(Array.from(pages[index].matchAll(/<@(\d{17,20})>/g), match => match[1]))].slice(0, 100);
      const nonce = createHash('sha256').update(`goal:${channelId}:${key}:${index}`).digest('hex').slice(0, 24);
      await channel.send({ content: pages[index], nonce, enforceNonce: true, allowedMentions: { parse: [], users },
        flags: MessageFlags.SuppressEmbeds });
      posts.advance(key, index + 1);
    }
  } catch (error) {
    console.error(`討論串 ${channelId} 無法發送待辦公告`, error.code ?? error.message);
  } finally {
    thread.goalsRunning = false;
  }
}

function budgetText(state, now) {
  const { codex, limit, remaining, blocked } = modelBudget(state, now);
  const reset = !codex ? '台灣時間午夜重置。' : codex.reset_at
    ? `依 Codex 額度視窗重置，下次檢查點 <t:${Math.floor(codex.reset_at / 1000)}:R>。`
    : '等 Codex 回報額度重置時間。';
  return blocked ? blockedNotice : `本串這輪還剩 **${remaining} / ${limit} 則** @PUAbird 聊天額度。${reset}
-# 只有 @PUAbird 聊天會扣額度；/daily、點名、回嘴、榜單、待辦提醒和 @PUAbird 代下指令都不扣。`;
}

// Runs a daily-report or goal command; PUAbird's reply under a post never counts toward the budget.
// The reply is about that one post only, so the model gets no chat history or past records. A
// latest replies keep it from repeating itself.
function runCheckinCommand(thread, interaction, day) {
  return handleCheckinCommand(interaction, thread.state.checkins, day, async (task, input) => {
    const line = await generateReply(thread.state, task,
      { ...input, ...(task === '每日回報接話' ? { mode: pickDailyMood() } : {}), recentReplies: thread.recentQuips });
    if (line) thread.recentQuips = [line, ...thread.recentQuips].slice(0, 8);
    return line;
  });
}

// "@PUAbird 我今天的紀錄" and the like: runs the command the member means and returns true, or
// returns false so the message is handled as chat. Works even when the chat budget is used up.
// The preview with Create / Cancel buttons, or why an issue cannot be opened now.
function issueProposal(userId, title, body) {
  if (!issues.enabled) return { content: 'PUAbird 還沒設定 GitHub（.env 要有 GITHUB_TOKEN 和 GITHUB_REPO），現在開不了 issue。' };
  const proposal = issues.propose(userId, title, body);
  return proposal.error ? { content: proposal.error } : proposal.message;
}

async function runMentionCommand(thread, message, input) {
  if (!looksLikeCommand(input)) return false;
  const { checkins } = thread.state;
  const day = taipeiDayAt(message.createdTimestamp);
  let command = null;
  if (!modelBudget(thread.state).blocked) {
    command = await bird.command(commandContext(input, checkins, message.author.id, day, message.createdTimestamp))
      .catch(error => {
        console.error('判斷 @PUAbird 指令失敗', error.code ?? error.message);
        return ruleCommand(input);
      });
  } else {
    command = ruleCommand(input);
  }
  if (!command || command.command === 'none') return false;
  if (command.command === 'issue') {
    await message.reply({ ...issueProposal(message.author.id, command.title, command.body),
      allowedMentions: { parse: [], repliedUser: false }, flags: MessageFlags.SuppressEmbeds });
    return true;
  }
  const { commandName, options } = slashCommand(command);
  const interaction = messageInteraction(message, commandName, options);
  if (commandName === 'budget') await interaction.reply({ content: budgetText(thread.state, Date.now()) });
  else await runCheckinCommand(thread, interaction, day);
  return true;
}

async function pressIssueButton(interaction, key, action) {
  let result;
  try {
    result = await issues.press(key, action, interaction.user.id);
  } catch (error) {
    console.error('開 GitHub issue 失敗', error.message);
    return interaction.reply({ content: 'GitHub 那邊出錯了，issue 沒有開成，等一下再試。', flags: MessageFlags.Ephemeral });
  }
  if (result.error) return interaction.reply({ content: result.error, flags: MessageFlags.Ephemeral });
  const content = result.cancelled
    ? '已取消，沒有開 issue。'
    : `已用 PUAbird 的 GitHub 帳號開好 issue：**${escapeMarkdown(result.title)}**\n${result.url}`;
  return interaction.update({ content, components: [], allowedMentions: { parse: [] } });
}

async function handleInteraction(interaction) {
  const thread = threads.get(interaction.channelId);
  if (interaction.isChatInputCommand() && checkinCommands.some(command => command.name === interaction.commandName)) {
    if (!thread || !interaction.channel?.isThread()) {
      return interaction.reply({ content: '請在已設定的 PUAbird 討論串使用此指令。', flags: MessageFlags.Ephemeral });
    }
    const day = taipeiDayAt(interaction.createdTimestamp);
    if (interaction.commandName === 'budget') {
      return interaction.reply({ content: budgetText(thread.state, interaction.createdTimestamp), flags: MessageFlags.Ephemeral });
    }
    if (interaction.commandName === 'issue') {
      const proposal = issueProposal(interaction.user.id, interaction.options.getString('title'),
        interaction.options.getString('body') ?? '');
      return interaction.reply({ ...proposal, flags: MessageFlags.SuppressEmbeds });
    }
    if (interaction.commandName === 'test-reminder') {
      if (!canManageLeaderboard(interaction)) {
        return interaction.reply({ content: '需要管理討論串或管理伺服器權限。', flags: MessageFlags.Ephemeral });
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const at = nextMorningAt(Date.now(), taipeiDayAt());
      const open = thread.state.checkins.goals.list();
      if (!open.length) {
        return interaction.editReply({ content: `<t:${Math.floor(at / 1000)}:f> 的待辦提醒預覽：目前沒有人有待辦，那天早上不會發文。` });
      }
      const pages = await buildMorningBoard(open, (task, context) => generateReply(thread.state, task, context), at,
        recentMorningNotes(thread.state), `待辦提醒預覽（只有你看得到，正式版 <t:${Math.floor(at / 1000)}:f> 發布並 @ 有待辦的人）`);
      const [first, ...rest] = pages;
      await interaction.editReply({ content: first, allowedMentions: noMentions, flags: MessageFlags.SuppressEmbeds });
      for (const content of rest) {
        await interaction.followUp({ content, allowedMentions: noMentions, flags: MessageFlags.Ephemeral | MessageFlags.SuppressEmbeds });
      }
      return;
    }
    if (interaction.commandName === 'test-leaderboard') {
      if (!canManageLeaderboard(interaction)) {
        return interaction.reply({ content: '需要管理討論串或管理伺服器權限。', flags: MessageFlags.Ephemeral });
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const sample = interaction.options.getBoolean('sample');
      const rows = sample ? [
        { owner: '阿巴（測試）', note: '修完登入 bug，Windows 的登入測試全過。' },
        { owner: '阿巴（測試）', note: '補了三個 CSV 匯出測試。' },
        { owner: '阿凱（測試）', note: '關了十個 issue，剩一個在等重現步驟。' },
        { owner: '小林（測試）', note: null },
      ] : thread.state.checkins.leaderboardRows(day);
      const pages = await buildDailyLeaderboard(rows,
        (task, context) => generateReply(thread.state, task, context),
        `晚間榜單預覽（只有你看得到，正式版 ${thread.state.checkins.leaderboardTime()} 公開發布）`,
        sample ? [{ title: '把 CSV 匯出寫完' }] : thread.state.checkins.goals.list(), recentNotes(thread.state));
      if (!sample) {
        pages.push(...goalBoard(thread.state.checkins.goals.list(), '今晚還沒完成的待辦', Date.now()));
      }
      const [first, ...rest] = pages;
      await interaction.editReply({ content: first, allowedMentions: noMentions, flags: MessageFlags.SuppressEmbeds });
      for (const content of rest) {
        await interaction.followUp({ content, allowedMentions: noMentions,
          flags: MessageFlags.Ephemeral | MessageFlags.SuppressEmbeds });
      }
      return;
    }
    return runCheckinCommand(thread, interaction, day);
  }
  if (!thread || !(interaction.isButton() || interaction.isModalSubmit())) return;
  const issueButton = /^bird:issue:(create|cancel):([0-9a-f]{12})$/.exec(interaction.customId);
  if (issueButton && interaction.isButton()) return pressIssueButton(interaction, issueButton[2], issueButton[1]);
  const { state, pending } = thread;
  const match = /^bird:(reply|submit):(\d{13}):(\d{17,20})$/.exec(interaction.customId);
  if (!match) return;
  const [, action, roundId, userId] = match;
  const round = Number(roundId);
  const respond = content => interaction.reply({ content, flags: MessageFlags.Ephemeral });
  if (userId !== interaction.user.id) return respond('這是別人的回嘴按鈕，找找 PUAbird 給你的那則。');
  const call = state.rollCall.get(round, userId);
  if (round !== roundAt() || !call?.posted) return respond('這輪已結束，等下次晚點名吧。');
  const turns = JSON.parse(call.turns);
  if (turns.length >= LIMIT) return respond('今晚三次回嘴都用完啦，貓頭鷹也是要休息的。');
  if (modelBudget(state).blocked) return respond(blockedNotice);
  const session = `${round}:${userId}`;
  if (pending.has(session)) return respond('PUAbird 還在想上一句，等一下再回嘴。');

  if (action === 'reply' && interaction.isButton()) {
    const field = new TextInputBuilder().setCustomId('text').setLabel('你想對 PUAbird 說什麼？')
      .setStyle(TextInputStyle.Paragraph).setMaxLength(500).setRequired(true);
    return interaction.showModal(new ModalBuilder().setCustomId(`bird:submit:${session}`)
      .setTitle(`回嘴 PUAbird（剩 ${LIMIT - turns.length} 次）`)
      .addComponents(new ActionRowBuilder().addComponents(field)));
  }
  if (action !== 'submit' || !interaction.isModalSubmit()) return;

  const input = interaction.fields.getTextInputValue('text').trim();
  if (!input) return respond('PUAbird 沒聽到，寫一句再送出吧。');
  const day = taipeiDayAt(interaction.createdTimestamp);
  pending.add(session);
  try {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    let reply;
    try {
      const context = await chatContext(interaction.channel, interaction.createdTimestamp);
      reply = await generateReply(state, '回嘴', {
        target: aboutMember(state, userId, interaction.createdTimestamp),
        opening: round >= day ? call.line : undefined,
        turns: turns.filter(turn => (turn.at ?? round) >= day),
        input, thread: threadContext(context, userId),
      });
    } catch (error) {
      console.error('PUAbird 回覆失敗', error.code ?? error.message);
      return await interaction.editReply('PUAbird 卡住了，等一下再試。');
    }
    if (round !== roundAt()) {
      return await interaction.editReply('這次回嘴已過期，請重新打開最新的點名。');
    }
    if (!reply) {
      return await interaction.editReply(blockedNotice);
    }
    if (!state.rollCall.saveTurn(round, userId, call.turns, { input, reply, at: interaction.createdTimestamp })) {
      return await interaction.editReply('這次回嘴已被處理，請重新打開點名。');
    }
    try {
      const sent = await interaction.channel.send({
        content: `<@${userId}>\n> ${escapeMarkdown(input).replaceAll('\n', '\n> ')}\n\n${reply}\n-# 本輪剩 ${LIMIT - turns.length - 1} 次`,
        allowedMentions: noMentions,
        flags: MessageFlags.SuppressEmbeds,
        nonce: interaction.id,
        enforceNonce: true,
      });
      // A comeback is a conversation with the bird too: keep the member's line and the answer.
      state.chat.record({
        id: interaction.id, authorId: userId, day, at: interaction.createdTimestamp, content: input, toBird: true,
      });
      recordBirdReply(state, sent, interaction.id, reply);
    } catch (error) {
      console.error('回嘴送出失敗', error.code ?? error.message);
      return await interaction.editReply('Discord 沒有確認送出。請先看 thread 裡是否已經出現回覆。');
    }
    await interaction.deleteReply();
  } finally {
    pending.delete(session);
  }
}

async function handleMessage(message) {
  const { channelId } = message;
  const thread = threads.get(channelId);
  if (!thread || !message.channel?.isThread() ||
    message.author.bot || message.webhookId || ![MessageType.Default, MessageType.Reply].includes(message.type)) return;
  const { state, manualRoasts } = thread;
  state.rollCall.recordSpeaker(message.author.id, message.createdTimestamp);
  const manual = roastRequest(message.content, client.user.id);
  state.chat.record({
    id: message.id, authorId: message.author.id, day: taipeiDayAt(message.createdTimestamp),
    at: message.createdTimestamp, content: message.content,
    toBird: Boolean(manual) || message.mentions.repliedUser?.id === client.user.id,
  });
  const authorId = message.author.id;
  if (manual && !manual.targets.length) {
    if (manualRoasts.has(authorId)) return;
    manualRoasts.add(authorId);
    try {
      if (await runMentionCommand(thread, message, manual.input)) return;
    } finally {
      manualRoasts.delete(authorId);
    }
  }
  const now = Date.now();
  const budget = modelBudget(state, now);
  if (budget.blocked || (manual && !budget.chat)) return;
  if (manual) {
    if (manualRoasts.has(authorId) || manualRoasts.size >= 2) return;
    manualRoasts.add(authorId);
  } else {
    if (state.checkins.tracking() || thread.scanning || manualRoasts.size ||
      now < thread.nextScanAt || message.content.trim().length < 6) return;
    thread.scanning = true;
    thread.nextScanAt = now + 2 * minute;
  }

  const typing = () => { void message.channel.sendTyping().catch(() => {}); };
  let typingTimer;
  if (manual) {
    typing();
    typingTimer = setInterval(typing, 8_000);
  }
  try {
    let target = message.author;
    let referenced;
    if (manual) {
      const mentioned = manual.targets.map(id => message.mentions.users.get(id)).find(user => user && !user.bot);
      if (message.reference?.messageId && (message.reference.channelId ?? channelId) === channelId) {
        referenced = await message.fetchReference().catch(() => undefined);
      }
      if (referenced?.createdTimestamp < taipeiDayAt(now)) referenced = undefined;
      target = mentioned ?? (referenced?.author && !referenced.author.bot ? referenced.author : message.author);
    }

    const page = [message, ...await recentMessages(message.channel, message.id)];
    const recent = chatWindow(page, taipeiDayAt(now));
    const line = await generateReply(state, manual ? '被標註聊天' : '主動插話', {
      input: manual ? manual.input : message.content.slice(0, 500),
      thread: threadContext(recent, target.id),
      target: aboutMember(state, target.id, now, message.id),
      ...(manual ? {
        hasTarget: target.id !== authorId,
        quoted: referenced?.content.slice(0, 500),
        recentReplies: page.filter(item => item.createdTimestamp >= taipeiDayAt(now) && item.author.id === client.user.id && item.reference?.messageId)
          .slice(0, 4).map(item => item.content.slice(0, 200)),
        bot: { ...selfDescription, replyBackend },
      } : {}),
    });
    if (!line || (!manual && state.checkins.tracking())) return;
    const reply = manual ? parseMentionReply(line) : { content: line, banter: false };
    if (!reply.content) return;

    const sent = await message.channel.send({
      content: reply.banter && target.id !== authorId ? `<@${target.id}> ${reply.content}` : reply.content,
      reply: { messageReference: message.id, failIfNotExists: true },
      allowedMentions: { ...noMentions, repliedUser: false },
      flags: MessageFlags.SuppressEmbeds,
      nonce: message.id,
      enforceNonce: true,
    });
    recordBirdReply(state, sent, message.id, reply.content);
    if (!manual) thread.nextScanAt = Date.now() + 15 * minute;
  } finally {
    clearInterval(typingTimer);
    if (manual) manualRoasts.delete(authorId);
    else thread.scanning = false;
  }
}

client.on(Events.MessageCreate, message => {
  handleMessage(message).catch(error => console.error('插話或指定嗆人失敗', error.code ?? error.message));
});
client.on(Events.InteractionCreate, interaction => {
  handleInteraction(interaction).catch(error => console.error('Discord 互動失敗', error.code ?? error.message));
});
// Keep the stored chat in step with Discord: a deleted message can no longer be used to roast anyone.
client.on(Events.MessageDelete, message => {
  threads.get(message.channelId)?.state.chat.remove(message.id);
});
client.on(Events.MessageBulkDelete, (messages, channel) => {
  const chat = threads.get(channel.id)?.state.chat;
  if (chat) for (const id of messages.keys()) chat.remove(id);
});
client.on(Events.MessageUpdate, (_, message) => {
  const chat = threads.get(message.channelId)?.state.chat;
  if (chat && typeof message.content === 'string') chat.edit(message.id, message.content);
});

// The admin previews are registered in each thread's server, where they show up at once.
const previewCommands = new Set(['test-leaderboard', 'test-reminder']);

async function registerLeaderboardPreview() {
  const definitions = checkinCommands.filter(command => previewCommands.has(command.name))
    .map(command => { const { contexts, ...definition } = command.toJSON(); return definition; });
  const guilds = new Map();
  for (const channelId of threads.keys()) {
    try {
      const channel = await client.channels.fetch(channelId);
      if (channel?.isThread()) guilds.set(channel.guildId, channel.guild);
      else console.error(`無法為 ${channelId} 註冊預覽指令：設定的 ID 不是討論串`);
    } catch (error) {
      console.error(`無法讀取討論串 ${channelId} 以註冊預覽指令`, error.code ?? error.message);
    }
  }
  await Promise.all([...guilds.values()].flatMap(guild => definitions.map(async definition => {
    try {
      await guild.commands.create(definition);
      console.log(`/${definition.name} 已註冊到 ${guild.name}`);
    } catch (error) {
      console.error(`無法在 ${guild.name} 註冊 /${definition.name}`, error.code ?? error.message);
    }
  })));
}

client.once(Events.ClientReady, ready => {
  console.log(`PUAbird 已上線（${ready.user.tag}，${backend} 模式，${threads.size} 個討論串）`);
  if (issues.enabled) {
    // Replies on GitHub (its own issues, and wherever it is @-mentioned) and tells the first thread.
    const [firstThreadId, firstThread] = threads.entries().next().value;
    const watchIssues = createIssueWatcher({
      github, repo: githubRepo, today: () => taipeiDayAt(),
      statePath: 'data/github-issues.json',
      bird: (task, context) => generateReply(firstThread.state, task, context),
      notify: async ({ commenter, number, title, url, pullRequest, reason }) => {
        const channel = await client.channels.fetch(firstThreadId);
        const where = `${pullRequest ? 'PR' : 'issue'} #${number}「${escapeMarkdown(title)}」`;
        const what = reason === 'mention' ? `在 ${where} 標了 PUAbird` : `回了 ${where}`;
        await channel.send({
          content: `GitHub 上 **${escapeMarkdown(commenter)}** ${what}，PUAbird 已經去回他了：<${url}>`,
          allowedMentions: { parse: [] },
        });
      },
    });
    const watch = () => void watchIssues().catch(error => console.error('檢查 GitHub 留言失敗', error.message));
    watch();
    setInterval(watch, 120_000);
  }
  if (github) {
    void github.login()
      .then(login => console.log(`GitHub 帳號：${login}`))
      .catch(error => console.error('GitHub token 無法使用，請檢查 .env 的 GITHUB_TOKEN', error.message));
  }
  const rollCalls = () => {
    const today = taipeiDayAt();
    for (const [channelId, thread] of threads) {
      thread.state.chat.purgeBefore(today);
      void rollCall(channelId, thread);
      void publishGoalAnnouncements(channelId, thread);
    }
  };
  rollCalls();
  setInterval(rollCalls, 15_000);
  if (readCodexLimits) {
    const monitor = () => void monitorCodexBudget().catch(error =>
      console.error('Codex 額度監測失敗', error.message));
    monitor();
    setInterval(monitor, 15_000);
  }
  for (const command of checkinCommands) {
    if (previewCommands.has(command.name)) continue;
    void ready.application.commands.create(command.toJSON()).catch(error =>
      console.error(`無法註冊 /${command.name}`, error.code ?? error.message));
  }
  void registerLeaderboardPreview().catch(error =>
    console.error('無法註冊預覽指令', error.code ?? error.message));
  void ready.application.commands.fetch()
    .then(commands => Promise.all(
      commands.filter(command => ['report', 'progress', 'join', 'daily-remove', 'test-reminder'].includes(command.name)).map(command => command.delete()),
    ))
    .catch(error => console.error('無法移除已停用的指令', error.code ?? error.message));
});
await client.login(token);
