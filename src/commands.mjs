// Slash commands for daily reports and goals, and how each one answers.
import { escapeMarkdown, InteractionContextType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { goalDeadline, goalLine, morningGoalTime } from './goals.mjs';
import { formatId, parseId } from './ids.mjs';
import { preview } from './leaderboard.mjs';
import { checkinQuip, goalQuip } from './persona/lines.mjs';

export const checkinCommands = [
  new SlashCommandBuilder().setName('leave').setDescription('退出這個討論串的每日回報與排行'),
  new SlashCommandBuilder().setName('daily').setDescription('公開登記一件完成事項')
    .addStringOption(option => option.setName('note').setDescription('今天做了什麼，原文和鳥的回覆都會公開')
      .setRequired(true).setMaxLength(250))
    .addBooleanOption(option => option.setName('rejoin').setDescription('曾退出時，設為 True 可恢復參與'))
    .addStringOption(option => option.setName('goal').setDescription('完成的待辦 ID，例如 00000001，可選填')
      .setMinLength(1).setMaxLength(9)),
  new SlashCommandBuilder().setName('goal').setDescription('登記自己的待辦')
    .addSubcommand(command => command.setName('add').setDescription('登記一件預計完成的事')
      .addStringOption(option => option.setName('title').setDescription('預計要完成的事')
        .setRequired(true).setMaxLength(120))
      .addStringOption(option => option.setName('deadline').setDescription('台灣時間 HH:MM 或 YYYY-MM-DD HH:MM，預設今天 22:00')
        .setMaxLength(16)))
    .addSubcommand(command => command.setName('done').setDescription('把自己的待辦標記為完成，會公開成一筆每日進度')
      .addStringOption(option => option.setName('id').setDescription('待辦的 ID，例如 00000001')
        .setRequired(true).setMinLength(1).setMaxLength(9))
      .addStringOption(option => option.setName('note').setDescription('補充做了什麼，省略時用待辦名稱')
        .setMaxLength(250))),
  new SlashCommandBuilder().setName('remove').setDescription('用 ID 移除自己的每日回報或待辦')
    .addStringOption(option => option.setName('id').setDescription('回報或待辦旁顯示的 ID，例如 00000001')
      .setRequired(true).setMinLength(1).setMaxLength(9)),
  new SlashCommandBuilder().setName('my-summary').setDescription('私下查看自己的待辦與每日回報')
    .addStringOption(option => option.setName('date').setDescription('日期 YYYYMMDD，例如 20261207。預設今天（台灣時間）')
      .setMinLength(8).setMaxLength(8)),
  new SlashCommandBuilder().setName('leaderboard').setDescription('所有人都能用：私下查看今天每個人的完成數排名、完成事項和待辦'),
  new SlashCommandBuilder().setName('test-leaderboard').setDescription('管理員：私下預覽今晚自動公開發布、附 Summary 的晚間榜單')
    .addBooleanOption(option => option.setName('sample').setDescription('用兩位虛構成員測試')),
  new SlashCommandBuilder().setName('budget').setDescription('查詢本串還剩幾則 @情勒鳥 聊天額度'),
  new SlashCommandBuilder().setName('bird-settings').setDescription('設定本串每日榜單時間')
    .addStringOption(option => option.setName('time').setDescription('台灣時間 HH:MM，例如 22:00')
      .setRequired(true).setMinLength(5).setMaxLength(5)),
  new SlashCommandBuilder().setName('bird-help').setDescription('查看情勒鳥的用途和指令'),
].map(command => command.setContexts(InteractionContextType.Guild));

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

function goalDue(goal, now) {
  const deadline = new Date(goal.due + 8 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ');
  return `${goalLine(goal)}｜截止 ${deadline}${goal.due <= now ? '（已逾期）' : ''}`;
}

function quote(value) {
  return escapeMarkdown(value).split('\n').map(line => `> ${line}`).join('\n');
}

// Every public record post looks the same: who and what, the text quoted, then the ID line.
function recordPost(user, heading, text, footer) {
  return `**<@${user}> ${heading}**\n${quote(text)}\n-# ${footer}`;
}

// birdReply(task, context) asks the model for PUAbird's reply under a post; it may be omitted.
export async function handleCheckinCommand(interaction, checkins, day, birdReply) {
  const { options, commandName, user } = interaction;
  const respond = content => interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  const publicPost = content => ({ content, flags: MessageFlags.SuppressEmbeds, allowedMentions: { parse: [] } });
  if (commandName === 'bird-help') {
    return respond([
      '- `/daily note:` 公開回報完成事項，首次使用會自動登記。',
      '- `/goal add title:` 登記待辦，預設今天 22:00 截止。',
      '- `/goal done id:` 把待辦標記完成，會公開成一筆每日進度。也可以用 `/daily goal:` 附上待辦 ID。',
      '- `/leave` 退出每日回報。要恢復參與，用 `/daily` 並把 `rejoin` 設為 True。',
      '- `/remove id:` 移除自己的待辦或每日回報。',
      '- `/leaderboard` 私下查看今天所有人的進度：依完成筆數排名，列出每人的完成事項和待辦。只有你看得到。',
      '- `/my-summary` 私下看自己的完成事項和待辦，可選填完成回報的日期。',
      '- `/budget` 查剩餘的 @ 鳥聊天額度。只有 @ 鳥聊天會扣額度。',
      '- 也可以直接 `@情勒鳥 記錄`、`@情勒鳥 幫我新增待辦 寫報告`，鳥會幫你執行最接近的指令，不扣額度。',
      '- `/bird-settings time:` 設定每日榜單時間（管理員）。',
      '- `/test-leaderboard` 私下預覽今晚會公開發布、附 Summary 的晚間榜單（管理員）。',
      '',
      `台灣時間 ${morningGoalTime} 公布今日待辦，**${checkins.leaderboardTime()}** 發布晚間榜單和剩餘待辦。截止前兩小時公開提醒。`,
    ].join('\n'));
  }
  if (commandName === 'leave') {
    return respond(checkins.leave(user.id)
      ? '你已退出本串的每日回報，之後的榜單會略過你。要回來時，用 /daily 並把 rejoin 設為 True。'
      : '你目前沒有加入本串的每日回報。');
  }
  if (commandName === 'goal') {
    if (options.getSubcommand() === 'done') {
      const goal = parseId(options.getString('id', true));
      if (goal === null) return respond('待辦 ID 請填 8 位數字，例如 00000001。');
      const pending = checkins.goals.forOwner(user.id).find(item => item.id === goal);
      if (!pending) return respond('找不到你還沒完成的這筆待辦，請用 /my-summary 確認 ID。');
      return postDaily(options.getString('note')?.trim() || pending.title, goal, false);
    }
    if (options.getSubcommand() !== 'add') return respond('要移除待辦，請改用 /remove id:待辦的 ID。');
    const title = options.getString('title', true).trim();
    const deadline = goalDeadline(options.getString('deadline'), day, interaction.createdTimestamp);
    if (!title || deadline === null) {
      return respond('請填寫目標名稱和未來的截止時間。格式為 HH:MM 或 YYYY-MM-DD HH:MM，省略時預設今天 22:00。');
    }
    const { optedOut, recordId: id } = checkins.addGoal(user.id, title, deadline, interaction.id);
    if (optedOut) return respond('你已退出本串的每日回報。請先用 /daily 並將 rejoin 設為 True 恢復參與。');
    if (id === null) return respond('這次待辦已處理，請用 /my-summary 查看自己的待辦。');
    const entry = recordPost(user.id, '新增待辦', title, `ID ${formatId(id)}｜截止 <t:${Math.floor(deadline / 1000)}:f>`);
    const minutesLeft = Math.max(1, Math.ceil((deadline - interaction.createdTimestamp) / 60_000));
    return postWithReply(entry, '新增待辦接話', { title, minutesLeft }, () => goalQuip(title));
  }
  if (commandName === 'daily') {
    const note = options.getString('note', true).trim();
    if (!note) return respond('請填寫今天做了什麼。');
    const goalInput = options.getString('goal');
    const goal = goalInput == null ? null : parseId(goalInput);
    if (goalInput != null && goal === null) return respond('待辦 ID 請填 8 位數字，例如 00000001。');
    return postDaily(note, goal, options.getBoolean('rejoin') === true);
  }
  // Saves a daily report, optionally completing one of the member's goals, and posts it.
  async function postDaily(note, goal, rejoin) {
    const saved = checkins.checkin(user.id, day, note, interaction.id, rejoin, goal);
    if (saved.optedOut) return respond('你已退出本串的每日回報。要重新加入，請用 /daily 並把 rejoin 設為 True。');
    if (saved.invalidGoal) return respond('找不到這筆還沒完成的待辦。請確認 ID，或省略 goal 直接回報。');
    if (!saved.changes) return respond('這次回報已處理，請用 /my-summary 查看自己的紀錄。');
    const heading = goal === null ? '的每日進度' : `的每日進度｜完成待辦 #${formatId(goal)}`;
    const entry = recordPost(user.id, heading, note, `ID ${formatId(saved.recordId)}`);
    return postWithReply(entry, '每日回報接話', { note }, () => checkinQuip(note));
  }
  // Posts the entry with PUAbird's reply below it, or a fixed line when the model has none.
  async function postWithReply(entry, task, context, fallback) {
    if (!birdReply) return interaction.reply(publicPost(entry));
    // A defer only shows Discord's loading state. The final post is published once.
    await interaction.deferReply();
    let line;
    try {
      line = await birdReply(task, context);
    } catch (error) {
      console.error(`${task}失敗`, error.code ?? error.message);
    }
    const quip = checkins.joined(user.id) ? line || fallback() : '';
    return interaction.editReply(publicPost([entry, quip].filter(Boolean).join('\n\n')));
  }
  if (commandName === 'remove') {
    const id = parseId(options.getString('id', true));
    if (id === null) return respond('請填紀錄旁的 8 位數 ID，例如 00000001。');
    const removed = checkins.removeRecord(user.id, id);
    return respond(removed ? `已移除${removed} #${formatId(id)}。` : '找不到你可以移除的紀錄，請確認 ID。');
  }
  if (commandName === 'leaderboard' || commandName === 'my-summary') {
    const personal = commandName === 'my-summary';
    const now = interaction.createdTimestamp;
    const dateInput = personal ? options.getString('date') : null;
    const date = dateInput?.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
    if (dateInput && (!/^\d{8}$/.test(dateInput) || !validDate(date))) return respond('請輸入有效日期（例如 20261207）。');
    const selectedDay = date ? Date.parse(`${date}T00:00:00+08:00`) : day;
    let messages;
    if (personal) {
      const done = checkins.completions(selectedDay, user.id);
      const goals = checkins.goals.forOwner(user.id);
      const lines = [`**我的進度｜${date ?? '今天'}（台灣時間）**`, '',
        ...memberLines(`**完成 ${done.length} 筆、待辦 ${goals.length} 件**`, done, goals, now)];
      if (done.length || goals.length) lines.push('', '-# 移除紀錄時，用 /remove 並填入該筆的 ID。');
      messages = splitMessage(lines.join('\n'));
    } else {
      const rows = checkins.completions(selectedDay);
      if (!rows.length) return respond('這個討論串還沒有人參加每日回報。用 /daily 回報第一筆就會加入。');
      const ranked = rankMembers(rows);
      // The ranking comes first on its own, then everyone's items in as many messages as needed.
      const ranking = ['**今日進度排行榜（台灣時間）**', ...ranked.map(member => member.title),
        '', `-# 每個人的完成事項和待辦在下面。只有你看得到；晚上 ${checkins.leaderboardTime()} 會在串裡公開發布附 Summary 的晚間榜單。`];
      messages = [...splitMessage(ranking.join('\n')),
        ...packMessages(ranked.map(member => memberLines(`**${member.title}**`, member.done, member.goals, now).join('\n')))];
    }
    const [first, ...rest] = messages;
    await respond(first);
    for (const content of rest) {
      await interaction.followUp({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    }
    return;
  }
  if (commandName === 'bird-settings') {
    if (!canManageLeaderboard(interaction)) {
      return respond('需要管理討論串或管理伺服器權限。');
    }
    const time = options.getString('time', true);
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return respond('請用 24 小時格式 HH:MM，例如 22:00。');
    checkins.setLeaderboardTime(time);
    return respond(`本串每日榜單將在台灣時間 **${time}** 發布。`);
  }
}

// One member's progress: a title line, then what they finished and what is still open.
function memberLines(title, done, goals, now) {
  return [
    title,
    '完成：',
    ...done.length ? done.map(row => `- #${formatId(row.record_id)} ${preview(row.note, 96)}`) : ['- 今天還沒有完成紀錄'],
    '',
    '待辦：',
    ...goals.length ? goals.map(goal => `- ${goalDue(goal, now)}`) : ['- 沒有待辦'],
  ];
}

// Members ranked by how many things they finished today, most first. Members with the same
// count share a rank.
function rankMembers(rows) {
  const members = new Map();
  for (const row of rows) {
    const member = members.get(row.owner) ?? { owner: row.owner, done: [], goals: [] };
    members.set(row.owner, member);
    if (row.kind === 'goal') member.goals.push({ id: row.record_id, title: row.note, due: row.due });
    else if (row.note !== null) member.done.push(row);
  }
  const ranked = [...members.values()]
    .sort((a, b) => b.done.length - a.done.length || b.goals.length - a.goals.length || a.owner.localeCompare(b.owner));
  let rank = 0;
  return ranked.map((member, index) => {
    if (!index || member.done.length < ranked[index - 1].done.length) rank = index + 1;
    return { ...member, title: `第 ${rank} 名｜<@${member.owner}>｜完成 ${member.done.length} 筆、待辦 ${member.goals.length} 件` };
  });
}

// Discord allows 2000 characters a message. Splits on line breaks; a single longer line is cut.
export function splitMessage(text, limit = 2000) {
  const messages = [''];
  for (const line of text.split('\n').map(line => line.slice(0, limit))) {
    const last = messages.at(-1);
    if (last && last.length + 1 + line.length > limit) messages.push(line);
    else messages[messages.length - 1] = last ? `${last}\n${line}` : line;
  }
  return messages;
}

// Puts whole sections together into as few messages as fit; a section only splits when it alone
// is too long.
export function packMessages(sections, limit = 2000) {
  const messages = [];
  for (const section of sections) {
    for (const piece of splitMessage(section, limit)) {
      if (messages.length && messages.at(-1).length + 2 + piece.length <= limit) messages[messages.length - 1] += `\n\n${piece}`;
      else messages.push(piece);
    }
  }
  return messages;
}

export function canManageLeaderboard(interaction) {
  const permissions = interaction.memberPermissions;
  return permissions?.has(PermissionFlagsBits.ManageThreads) || permissions?.has(PermissionFlagsBits.ManageGuild);
}
