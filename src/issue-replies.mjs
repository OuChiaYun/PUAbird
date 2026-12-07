// Answering comments on the issues PUAbird opened. Every two minutes the bot asks GitHub for
// comments newer than its cursor; for each new comment on one of its own issues it posts a reply
// that @-mentions the commenter, guilt-trips them into fixing it (only the owner and
// collaborators; others get a polite thanks) and suggests a fix in ten sentences or fewer.
import { readFileSync, writeFileSync } from 'node:fs';

export const REPLIES_PER_ISSUE_PER_DAY = 5;
const TRUSTED = new Set(['OWNER', 'COLLABORATOR', 'MEMBER']);
// On the first run, and after a long downtime, only the last hour is answered.
const LOOKBACK_MS = 3_600_000;

export function createIssueWatcher({ github, repo, bird, statePath, notify = async () => {}, today, now = Date.now }) {
  const saved = load(statePath);
  const oldest = new Date(now() - LOOKBACK_MS).toISOString();
  const state = { cursor: saved?.cursor > oldest ? saved.cursor : oldest, handled: saved?.handled ?? [] };
  const issues = new Map();
  const repliesToday = new Map();
  let etag = null;
  let me = null;
  let running = false;

  async function answer(comment) {
    const number = Number(/\/issues\/(\d+)$/.exec(comment.issue_url)?.[1]);
    if (!number) return;
    if (!issues.has(number)) issues.set(number, await github.issue(repo, number));
    const issue = issues.get(number);
    if (issue.user?.login !== me || issue.pull_request) return;
    const countKey = `${today()}:${number}`;
    if ((repliesToday.get(countKey) ?? 0) >= REPLIES_PER_ISSUE_PER_DAY) return;
    const discussion = (await github.issueComments(repo, number))
      .filter(item => item.id !== comment.id && Date.parse(item.created_at) <= Date.parse(comment.created_at))
      .slice(-15)
      .map(item => ({ author: item.user?.login, body: item.body?.slice(0, 1500) }));
    const text = await bird('GitHub issue 回覆', {
      issue: { title: issue.title, body: issue.body?.slice(0, 3000) ?? '' },
      comments: discussion,
      comment: { author: comment.user.login, body: comment.body?.slice(0, 3000) ?? '' },
      trusted: TRUSTED.has(comment.author_association),
    });
    if (!text) return;
    const url = await github.comment(repo, number, `@${comment.user.login} ${text}`);
    repliesToday.set(countKey, (repliesToday.get(countKey) ?? 0) + 1);
    await notify({ commenter: comment.user.login, number, title: issue.title, url });
  }

  return async function poll() {
    if (running) return;
    running = true;
    try {
      me ??= await github.login();
      const result = await github.commentsSince(repo, state.cursor, etag);
      etag = result.etag;
      if (!result.comments) return;
      const start = state.cursor;
      for (const comment of result.comments) {
        if (comment.updated_at > state.cursor) state.cursor = comment.updated_at;
        // Old comments that were only edited, comments already handled, and our own or other bots'.
        if (comment.created_at < start || state.handled.includes(comment.id)) continue;
        state.handled = [...state.handled, comment.id].slice(-200);
        if (comment.user?.login === me || comment.user?.type === 'Bot') continue;
        try {
          await answer(comment);
        } catch (error) {
          console.error(`回覆 GitHub 留言 ${comment.id} 失敗`, error.message);
        }
      }
      save(statePath, state);
    } finally {
      running = false;
    }
  };
}

function load(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

function save(path, state) {
  writeFileSync(path, JSON.stringify(state));
}
