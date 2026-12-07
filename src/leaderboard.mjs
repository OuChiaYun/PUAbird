// The evening leaderboard: when it is due and how its pages are laid out.
import { escapeMarkdown } from 'discord.js';
import { formatId } from './ids.mjs';
import { noteFallback, overallSummaryFallback, summaryTip } from './persona/lines.mjs';

export function preview(value, length) {
  return escapeMarkdown(value.replace(/\s+/g, ' ').slice(0, length));
}

export function scheduledLeaderboardDay(now, today, time) {
  const [hour, minute] = time.split(':').map(Number);
  const scheduled = today + (hour * 60 + minute) * 60_000;
  const day = now >= scheduled ? today : today - 86_400_000;
  return now - (scheduled + day - today) < 3_600_000 ? day : null;
}

// goals are the open goals ({ title }), which the closing Note may touch on.
export async function buildDailyLeaderboard(rows, bird, heading = '今天完成了什麼', goals = []) {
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
  const pages = [`**${heading}｜${total} 筆回報**`];
  const append = (section, continuation = '') => {
    const last = pages.length - 1;
    if (pages[last].length + section.length + 1 > 2000) pages.push(continuation + section.trimStart());
    else pages[last] += `\n${section}`;
  };
  const lineForEntry = entry =>
    `- ${entry.record_id ? `#${formatId(entry.record_id)} ` : ''}${preview(entry.note, 250)}`;
  let rank = 0;
  for (const [index, { label, entries, summary }] of summaries.entries()) {
    if (!index || entries.length < summaries[index - 1].entries.length) rank = index + 1;
    const title = `**第 ${rank} 名｜${label}｜${entries.length} 筆**`;
    const [first, ...rest] = entries;
    const continuation = `**${label}（續）**\n`;
    append(`\n${title}\n${first ? lineForEntry(first) : '- 今天沒有回報。'}`);
    for (const entry of rest) append(lineForEntry(entry), continuation);
    append(`**Summary**：${summary}`, continuation);
  }
  const overall = members.length ? await bird('榜單全體總結', {
    summaries: summaries.map(member => ({ records: member.records, summary: member.summary })),
  }).catch(() => null) : null;
  append(`\n**全體 Summary**\n${overall || overallSummaryFallback(total)}`);
  const note = await bird('榜單 Note', {
    records: summaries.flatMap(member => member.records),
    goals: goals.map(goal => goal.title),
  }).catch(() => null);
  append(`\n**Note**\n${note || noteFallback(total)}`);
  return pages;
}
