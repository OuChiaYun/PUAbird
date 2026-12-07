// The evening leaderboard: when it is due and how its pages are laid out.
import { escapeMarkdown } from 'discord.js';
import { formatId } from './ids.mjs';
import { splitMessage, packMessages } from './messages.mjs';
import { noteFallback, summaryTip } from './persona/lines.mjs';

// The Note at the end of a stored leaderboard, or null.
export function noteOf(pages) {
  return /\*\*Note\*\*\n([\s\S]+)$/.exec(pages.at(-1) ?? '')?.[1] ?? null;
}

export function preview(value, length) {
  return escapeMarkdown(value.replace(/\s+/g, ' ').slice(0, length));
}

export function scheduledLeaderboardDay(now, today, time) {
  const [hour, minute] = time.split(':').map(Number);
  const scheduled = today + (hour * 60 + minute) * 60_000;
  const day = now >= scheduled ? today : today - 86_400_000;
  return now - (scheduled + day - today) < 3_600_000 ? day : null;
}

// goals are the open goals ({ title }), which the closing Note may touch on; recentNotes are the
// Notes of the last few boards, so tonight's does not repeat them.
export async function buildDailyLeaderboard(rows, bird, heading = '今天完成了什麼', goals = [], recentNotes = []) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.owner)) groups.set(row.owner, []);
    if (row.note != null) groups.get(row.owner).push(row);
  }
  const total = rows.filter(row => row.note != null).length;
  // Most finished items first; the same count shares a rank.
  const members = [...groups].sort((a, b) => b[1].length - a[1].length);
  const summaries = [];
  for (let index = 0; index < members.length; index += 4) {
    const batch = members.slice(index, index + 4);
    summaries.push(...await Promise.all(batch.map(async ([owner, entries]) => {
      const records = [...new Set(entries.map(entry => entry.note.replace(/\s+/g, ' ').trim()))];
      const line = await bird('榜單成員總結', { records }).catch(() => null);
      const label = /^\d{17,20}$/.test(owner) ? `<@${owner}>` : escapeMarkdown(owner);
      return { label, entries, records, summary: line || summaryTip(records) };
    })));
  }
  let rank = 0;
  for (const [index, member] of summaries.entries()) {
    if (!index || member.entries.length < summaries[index - 1].entries.length) rank = index + 1;
    member.title = `第 ${rank} 名｜${member.label}｜${member.entries.length} 筆`;
  }
  const lineForEntry = entry =>
    `- ${entry.record_id ? `#${formatId(entry.record_id)} ` : ''}${preview(entry.note, 250)}`;
  const sections = summaries.map(({ title, entries, summary }) => [
    `**${title}**`,
    ...entries.length ? entries.map(lineForEntry) : ['- 今天沒有回報。'],
    `**Summary**：${summary}`,
  ].join('\n'));
  const note = await bird('榜單 Note', {
    records: summaries.flatMap(member => member.records),
    goals: goals.map(goal => goal.title),
    recentNotes,
  }).catch(() => null);
  sections.push(`**Note**\n${note || noteFallback()}`);
  // The ranking is its own message; everyone's items and the Note follow in as many as needed.
  const ranking = [`**${heading}｜${total} 筆回報**`, ...summaries.map(member => member.title)].join('\n');
  return [...splitMessage(ranking), ...packMessages(sections)];
}
