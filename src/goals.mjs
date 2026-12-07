// Goal deadlines and the goal boards posted at 11:00 and after the evening leaderboard.
import { escapeMarkdown } from 'discord.js';
import { formatId } from './ids.mjs';
import { morningNoteFallback } from './persona/lines.mjs';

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

export function goalLine(goal) {
  return `#${formatId(goal.id)} ${escapeMarkdown(goal.title)}`;
}

// markOverdue: false leaves out the （已逾期） marks, as the 11:00 reminder does.
export function goalBoard(rows, heading, now, markOverdue = true) {
  const pages = [`**${heading}｜${rows.length} 件**`];
  if (!rows.length) return [`${pages[0]}\n目前沒有待辦事項。`];
  let owner;
  for (const goal of rows) {
    const label = `**<@${goal.owner}>**`;
    const overdue = markOverdue && goal.due <= now ? '（已逾期）' : '';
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

// The 11:00 post: everyone's open goals, then a Note. It does not call out overdue goals.
// recentNotes are the Notes of the last few mornings.
export async function buildMorningBoard(goals, bird, now, recentNotes = [], heading = '早安，大家今天的待辦') {
  const pages = goalBoard(goals, heading, now, false);
  const note = await bird('早晨待辦 Note', {
    // Counts only: the Note is about having goals, not about what they say.
    open: goals.length,
    recentNotes,
  }).catch(() => null);
  const section = `**Note**\n${note || morningNoteFallback()}`;
  if (pages.at(-1).length + 2 + section.length <= 2000) pages[pages.length - 1] += `\n\n${section}`;
  else pages.push(section);
  return pages;
}

// The next time the 11:00 board goes out: today's if it has not happened yet, otherwise tomorrow's.
export function nextMorningAt(now, today) {
  const [hourOfDay, minute] = morningGoalTime.split(':').map(Number);
  const todays = today + (hourOfDay * 60 + minute) * 60_000;
  return now < todays ? todays : todays + 24 * hour;
}
