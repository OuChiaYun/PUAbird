// Turning Discord messages into material for the model, and picking who gets roll-called.
import { randomInt } from 'node:crypto';

export const CONTEXT_MIN = 24;

// Chat material for the model: every member message from today. If today is quiet, the most
// recent earlier messages fill it up to `min`. Input and output are newest first.
export function chatWindow(messages, since, min = CONTEXT_MIN) {
  const human = [...messages]
    .filter(message => !message.author.bot && !message.webhookId && message.content.trim())
    .sort((a, b) => b.createdTimestamp - a.createdTimestamp);
  const today = human.filter(message => message.createdTimestamp >= since);
  return today.length >= min ? today : human.slice(0, Math.max(min, today.length));
}

export function samplesByAuthor(messages) {
  const result = new Map();
  for (const message of messages) {
    if (message.author.bot || message.webhookId || !message.content.trim()) continue;
    const samples = result.get(message.author.id) ?? [];
    if (samples.length < 12) samples.push(message.content.trim().slice(0, 400));
    result.set(message.author.id, samples);
  }
  for (const samples of result.values()) samples.reverse();
  return result;
}

export function threadContext(messages, targetId) {
  const speakers = new Map();
  const context = [];
  for (const message of messages) {
    if (message.author.bot || message.webhookId || !message.content.trim()) continue;
    const id = message.author.id;
    if (!speakers.has(id)) speakers.set(id, `成員 ${speakers.size + 1}`);
    context.push({
      speaker: id === targetId ? '當事人' : speakers.get(id),
      text: message.content.trim().slice(0, 250),
    });
    if (context.length === 24) break;
  }
  return context.reverse();
}

export function roastRequest(content, botId) {
  const userMention = /<@!?(\d{17,20})>/g;
  const ids = [...new Set(Array.from(content.matchAll(userMention), match => match[1]))];
  if (!ids.includes(botId)) return null;
  return { targets: ids.filter(id => id !== botId), input: content.replace(userMention, '').trim() };
}

export function selectMembers(counts, random = randomInt) {
  const frequent = [...counts].filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id]) => id);
  const pool = [...counts.keys()].filter(id => !frequent.includes(id));
  const selected = [...frequent];
  const max = 10;
  const target = Math.min(max, frequent.length + Math.ceil(pool.length / 2));
  while (selected.length < target) {
    selected.push(pool.splice(random(pool.length), 1)[0]);
  }
  return selected;
}
