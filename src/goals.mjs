// Goal deadlines and the goal boards posted at 11:00 and after the evening leaderboard.
import { escapeMarkdown } from 'discord.js';
import { formatId } from './ids.mjs';

const hour = 3_600_000;

export const morningGoalTime = '11:00';

export function goalDeadline(value, today, now) {
  if (value == null) return now < today + 22 * hour ? today + 22 * hour : null;
  const match = /^(?:(\d{4}-\d{2}-\d{2}) )?([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  if (!match) return null;
  const [, date, hours, minutes] = match;
  const base = date ? Date.parse(`${date}T00:00:00+08:00`) : today;
  if (!Number.isFinite(base) || (date && new Date(base + 8 * hour).toISOString().slice(0, 10) !== date)) return null;
  const deadline = base + Number(hours) * hour + Number(minutes) * 60_000;
  return deadline > now ? deadline : null;
}

export const reminderKey = id => `reminder:${id}`;

export function goalLine(goal) {
  return `${escapeMarkdown(goal.title)}（ID ${formatId(goal.id)}）`;
}

export function goalBoard(rows, heading, now) {
  const pages = [`**${heading}｜${rows.length} 件**`];
  if (!rows.length) return [`${pages[0]}\n目前沒有待辦事項。`];
  let owner;
  for (const goal of rows) {
    const label = `**<@${goal.owner}>**`;
    const overdue = goal.due <= now ? '（已逾期）' : '';
    const line = `- ${goalLine(goal)}｜截止 <t:${Math.floor(goal.due / 1000)}:f>${overdue}`;
    const section = owner === goal.owner ? line : `\n${label}\n${line}`;
    if (pages.at(-1).length + section.length + 1 > 2000) {
      pages.push(`${label}${owner === goal.owner ? '（續）' : ''}\n${line}`);
    } else {
      pages[pages.length - 1] += `\n${section}`;
    }
    owner = goal.owner;
  }
  return pages;
}
