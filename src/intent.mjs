// Turning "@PUAbird 我今天的紀錄" into the slash command it means. The model picks the command
// (not counted toward the @PUAbird chat budget); the existing command handler then runs it, so the
// result looks exactly like the slash command's.
import { MessageFlags } from 'discord.js';
import { formatId } from './ids.mjs';

// Only messages that mention records, goals, the board, the budget or help are worth asking about.
const commandWords = /紀錄|記錄|待辦|目標|todo|goal|daily|回報|進度|完成|做完|搞定|刪|移除|榜單|排行|leaderboard|summary|總結|額度|budget|指令|怎麼用|help|登記|新增|加一個|截止|issue|github|bug|建議/i;

export function looksLikeCommand(input) {
  return commandWords.test(input);
}

export const commandInstructions = `你幫 Discord bot 判斷使用者 @PUAbird 的這句話，是不是想執行下面其中一個指令。只輸出一行 JSON，不要任何其他文字。
可用的指令與欄位：
{"command":"my-summary","date":"YYYYMMDD 可省略"}：看自己的紀錄、待辦、今天做了什麼。
{"command":"leaderboard"}：看大家今天的完成紀錄與待辦、榜單、排行。
{"command":"daily","note":"做了什麼，250 字內"}：回報、登記今天完成的事。完成的是某個待辦時，改用 goal-done。
{"command":"goal-add","title":"要做的事，120 字內","deadline":"可省略，HH:MM 或 YYYY-MM-DD HH:MM"}：新增待辦、目標、提醒自己要做某事。
{"command":"goal-done","id":"待辦 ID","note":"可省略"}：把某個待辦標記完成。
{"command":"remove","id":"紀錄 ID"}：刪除、移除一筆自己的回報或待辦。
{"command":"budget"}：問 @PUAbird 聊天額度還剩多少。
{"command":"bird-help"}：問有哪些指令、怎麼用。
{"command":"issue","title":"issue 標題，80 字內","body":"issue 內容，可省略"}：要你到 GitHub repo 開 issue、回報 bug 或提功能建議。
{"command":"none"}：其他情況，包括閒聊、提問、吐槽，或只是提到這些字但沒有要執行。
規則：
- 意思不明確、缺少必要內容，或只是在聊天時，一律輸出 none。
- note、title 用使用者自己的話，去掉「幫我記」「新增待辦」這類指令詞，不要改寫或加料。
- issue 只在使用者明確要你開 issue、或要把 bug／建議回報到 GitHub 時才用。title 把他要回報的事整理成一句清楚的標題，body 放他描述的細節，別加他沒說的內容；他只說要隨便開一個測試用的 issue 時，title 寫成說明這是測試的簡短標題。
- 「完成某待辦」時，從 goals 裡找出他指的那筆並填它的 id；找不到或有多筆可能時輸出 none。
- remove 只在使用者明確說要刪除或移除，且從 records 或 goals 能確定是哪一筆時才用，否則輸出 none。
- 時間以 now（台灣時間）為準，換算成 deadline 或 date 的格式。`;

const limits = { note: 250, title: 120, deadline: 16, id: 9, date: 8, body: 2000 };
const required = { daily: ['note'], 'goal-add': ['title'], 'goal-done': ['id'], remove: ['id'], issue: ['title'] };
const fields = {
  'my-summary': ['date'], leaderboard: [], daily: ['note'], 'goal-add': ['title', 'deadline'],
  'goal-done': ['id', 'note'], remove: ['id'], budget: [], 'bird-help': [], issue: ['title', 'body'],
};

// Reads the model's JSON line. Anything unexpected becomes null, which means "just chat".
export function parseCommand(line) {
  const json = /\{[\s\S]*\}/.exec(line ?? '')?.[0];
  if (!json) return null;
  let value;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  const allowed = fields[value?.command];
  if (!allowed) return null;
  const command = { command: value.command };
  for (const key of allowed) {
    const field = value[key];
    if (field == null || field === '') continue;
    const text = String(field).trim();
    if (text) command[key] = text.slice(0, limits[key]);
  }
  if ((required[command.command] ?? []).some(key => !command[key])) return null;
  return command;
}

// Used when the model cannot be asked: only the unambiguous read-only requests.
export function ruleCommand(input) {
  if (/(?:指令|怎麼用|help)/i.test(input)) return { command: 'bird-help' };
  if (/(?:額度|budget)/i.test(input)) return { command: 'budget' };
  if (/(?:榜單|排行|leaderboard|大家)/i.test(input)) return { command: 'leaderboard' };
  if (/(?:我的|我今天|自己).{0,6}(?:紀錄|記錄|待辦|進度|回報)|^(?:紀錄|記錄|待辦|summary)$/i.test(input.trim())) {
    return { command: 'my-summary' };
  }
  return null;
}

// What the model is told about the member, so "完成剛剛那個待辦" can name a real ID.
export function commandContext(input, checkins, userId, day, now) {
  return {
    input,
    now: new Date(now + 8 * 3_600_000).toISOString().slice(0, 16).replace('T', ' '),
    goals: checkins.goals.forOwner(userId).map(goal => ({
      id: formatId(goal.id), title: goal.title,
      due: new Date(goal.due + 8 * 3_600_000).toISOString().slice(0, 16).replace('T', ' '),
    })),
    records: checkins.completions(day, userId).filter(row => row.kind !== 'goal' && row.note !== null)
      .map(row => ({ id: formatId(row.record_id), note: row.note })),
  };
}

// The slash command name and option values for a parsed command.
export function slashCommand(command) {
  const { command: name, ...options } = command;
  if (name === 'goal-add') return { commandName: 'goal', options: { ...options, subcommand: 'add' } };
  if (name === 'goal-done') return { commandName: 'goal', options: { ...options, subcommand: 'done' } };
  return { commandName: name, options };
}

// An object shaped like a slash-command interaction, answering in the thread as a reply to the
// message. Private answers become public replies: the member asked in the open.
export function messageInteraction(message, commandName, options) {
  const send = payload => message.reply({
    content: payload.content,
    files: payload.files,
    allowedMentions: { parse: [], repliedUser: false },
    flags: MessageFlags.SuppressEmbeds,
  });
  const value = key => options[key] ?? null;
  return {
    commandName,
    id: message.id,
    user: message.author,
    channel: message.channel,
    createdTimestamp: message.createdTimestamp,
    memberPermissions: message.member?.permissions ?? null,
    options: { getString: value, getInteger: value, getBoolean: value, getSubcommand: () => options.subcommand },
    reply: send,
    editReply: send,
    followUp: send,
    deferReply: async () => { await message.channel.sendTyping?.().catch(() => {}); },
  };
}
