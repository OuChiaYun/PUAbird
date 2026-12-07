// Opening GitHub issues from Discord. A request first becomes a preview with Create / Cancel
// buttons; only the member who asked can press them, and only then is the issue created with
// PUAbird's GitHub account. Each member can open ISSUES_PER_DAY issues per Taipei day.
import { randomBytes } from 'node:crypto';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, escapeMarkdown } from 'discord.js';

export const ISSUES_PER_DAY = 3;
const PREVIEW_MS = 10 * 60_000;

export function createIssueDesk({ github, repo, today, now = Date.now }) {
  const pending = new Map();
  const opened = new Map();
  const usedToday = userId => opened.get(`${today()}:${userId}`) ?? 0;
  return {
    enabled: Boolean(github && repo),
    repo,
    // Saves the request and returns the preview message, or a reason it cannot be opened.
    propose(userId, title, body = '') {
      if (usedToday(userId) >= ISSUES_PER_DAY) return { error: `你今天已經開了 ${ISSUES_PER_DAY} 則 issue，明天再來。` };
      const key = randomBytes(6).toString('hex');
      pending.set(key, { userId, title, body, expires: now() + PREVIEW_MS });
      return { key, message: issuePreview(repo, userId, title, body, key) };
    },
    // Create or Cancel was pressed. Returns { error } or { url } / { cancelled: true }.
    async press(key, action, userId) {
      const request = pending.get(key);
      if (!request || request.expires < now()) {
        pending.delete(key);
        return { error: '這個預覽已經過期或處理過了，要開的話請重新叫 PUAbird。' };
      }
      if (request.userId !== userId) return { error: '只有提出這個 issue 的人可以按。' };
      pending.delete(key);
      if (action === 'cancel') return { cancelled: true };
      if (usedToday(userId) >= ISSUES_PER_DAY) return { error: `你今天已經開了 ${ISSUES_PER_DAY} 則 issue，明天再來。` };
      const url = await github.createIssue(repo, request.title,
        `${request.body ? `${request.body}\n\n` : ''}---\n從 Discord 透過 PUAbird 建立。`);
      opened.set(`${today()}:${userId}`, usedToday(userId) + 1);
      return { url, title: request.title };
    },
  };
}

function issuePreview(repo, userId, title, body, key) {
  const quoted = body ? `\n${escapeMarkdown(body).split('\n').map(line => `> ${line}`).join('\n')}` : '';
  return {
    content: [
      `**要用 PUAbird 的 GitHub 帳號在 ${repo} 開這個 issue 嗎？**`,
      `**標題**：${escapeMarkdown(title)}${quoted}`,
      `-# 只有 <@${userId}> 能按，10 分鐘內有效。每人每天最多 ${ISSUES_PER_DAY} 則。`,
    ].join('\n'),
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`bird:issue:create:${key}`).setLabel('建立 issue').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`bird:issue:cancel:${key}`).setLabel('取消').setStyle(ButtonStyle.Secondary),
    )],
    allowedMentions: { parse: [] },
  };
}
