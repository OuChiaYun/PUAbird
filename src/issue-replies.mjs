// Answering on GitHub. Every two minutes the bot asks GitHub for comments and for issues / pull
// requests newer than its cursors, and replies to:
// - any comment on an issue PUAbird opened,
// - any comment in an issue or PR that @-mentions PUAbird's account,
// - a new issue or PR whose description @-mentions it.
// The reply @-mentions the person, guilt-trips them into fixing it (only the owner and
// collaborators; others get a polite thanks) and suggests a fix in ten sentences or fewer. For a
// pull request the model also reads its diff.
import { readFileSync, writeFileSync } from 'node:fs';

export const REPLIES_PER_ISSUE_PER_DAY = 5;
const TRUSTED = new Set(['OWNER', 'COLLABORATOR', 'MEMBER']);
// On the first run, and after a long downtime, only the last hour is answered.
const LOOKBACK_MS = 3_600_000;
const DIFF_LIMIT = 12_000;

export function createIssueWatcher({ github, repo, bird, statePath, notify = async () => {}, today, now = Date.now }) {
  const saved = load(statePath);
  const oldest = new Date(now() - LOOKBACK_MS).toISOString();
  const later = (value, floor) => (value > floor ? value : floor);
  const state = {
    cursor: later(saved?.cursor, oldest),
    issueCursor: later(saved?.issueCursor, oldest),
    handled: (saved?.handled ?? []).map(String),
  };
  const issues = new Map();
  const repliesToday = new Map();
  const etags = {};
  let me = null;
  let running = false;

  const mentionsMe = text => new RegExp(`(^|[^\\w-])@${me.replace(/[-.]/g, '\\$&')}(?![\\w-])`, 'i').test(text ?? '');
  const isOther = user => user?.login && user.login !== me && user.type !== 'Bot';

  async function getIssue(number) {
    if (!issues.has(number)) issues.set(number, await github.issue(repo, number));
    return issues.get(number);
  }

  // Writes and posts one reply on issue / PR `number` to `author`, who wrote `text`.
  async function reply(number, issue, author, text, association, createdAt, reason) {
    const countKey = `${today()}:${number}`;
    if ((repliesToday.get(countKey) ?? 0) >= REPLIES_PER_ISSUE_PER_DAY) return;
    const pullRequest = Boolean(issue.pull_request);
    const discussion = (await github.issueComments(repo, number))
      .filter(item => Date.parse(item.created_at) < Date.parse(createdAt))
      .slice(-15)
      .map(item => ({ author: item.user?.login, body: item.body?.slice(0, 1500) }));
    const diff = pullRequest ? await github.pullDiff(repo, number).catch(() => '') : '';
    const answer = await bird('GitHub issue 回覆', {
      kind: pullRequest ? 'pull request' : 'issue',
      issue: { title: issue.title, author: issue.user?.login, body: issue.body?.slice(0, 3000) ?? '' },
      ...(pullRequest ? { diff: diff.slice(0, DIFF_LIMIT), diffTruncated: diff.length > DIFF_LIMIT } : {}),
      comments: discussion,
      comment: { author, body: text?.slice(0, 3000) ?? '' },
      trusted: TRUSTED.has(association),
      ownIssue: issue.user?.login === me,
    });
    if (!answer) return;
    const url = await github.comment(repo, number, `@${author} ${answer}`);
    repliesToday.set(countKey, (repliesToday.get(countKey) ?? 0) + 1);
    await notify({ commenter: author, number, title: issue.title, url, pullRequest, reason });
  }

  async function onComment(comment) {
    const number = Number(/\/issues\/(\d+)$/.exec(comment.issue_url)?.[1]);
    if (!number) return;
    const mentioned = mentionsMe(comment.body);
    const issue = await getIssue(number);
    if (!mentioned && issue.user?.login !== me) return;
    await reply(number, issue, comment.user.login, comment.body, comment.author_association, comment.created_at,
      mentioned ? 'mention' : 'own');
  }

  async function onIssue(issue) {
    if (!mentionsMe(issue.body)) return;
    issues.set(issue.number, issue);
    await reply(issue.number, issue, issue.user.login, issue.body, issue.author_association, issue.created_at, 'mention');
  }

  // Walks one list (comments or issues) newer than state[cursorKey], handling each new item once.
  async function scan(list, cursorKey, prefix, handle) {
    const result = await list(repo, state[cursorKey], etags[cursorKey]);
    etags[cursorKey] = result.etag;
    if (!result.items) return;
    const start = state[cursorKey];
    for (const item of result.items) {
      if (item.updated_at > state[cursorKey]) state[cursorKey] = item.updated_at;
      const id = `${prefix}${item.id}`;
      // Old items that were only edited, items already handled, and our own or other bots'.
      if (item.created_at < start || state.handled.includes(id)) continue;
      state.handled = [...state.handled, id].slice(-300);
      if (!isOther(item.user)) continue;
      try {
        await handle(item);
      } catch (error) {
        console.error(`回覆 GitHub ${prefix === 'c' ? '留言' : 'issue/PR'} ${item.id} 失敗`, error.message);
      }
    }
  }

  return async function poll() {
    if (running) return;
    running = true;
    try {
      me ??= await github.login();
      await scan(github.commentsSince, 'cursor', 'c', onComment);
      await scan(github.issuesSince, 'issueCursor', 'i', onIssue);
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
