// PUAbird's own GitHub account , used through the token in GITHUB_TOKEN.
// The account's password, 2FA and e-mail stay with the owner; the bot only holds the token.

// Returns null when no token is set, so the bot runs without GitHub.
export function createGitHub(token, request = fetch) {
  if (!token) return null;
  const send = (path, options = {}) => request(`https://api.github.com${path}`, {
      ...options,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'User-Agent': 'PUAbird-discord-bot',
        'X-GitHub-Api-Version': '2022-11-28',
        ...options.headers,
      },
      signal: AbortSignal.timeout(15_000),
    });
  const call = async (path, options) => {
    const response = await send(path, options);
    if (!response.ok) throw new Error(`GitHub API HTTP ${response.status}`);
    return response.json();
  };
  return {
    // The account the token belongs to.
    login: async () => (await call('/user')).login,
    // Opens an issue in repo ("owner/name") and returns its URL.
    createIssue: async (repo, title, body) => (await call(`/repos/${repo}/issues`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, body }),
    })).html_url,
    // Comments in repo updated since `since` (ISO time), oldest first. Given the ETag of the last
    // answer, an unchanged list comes back as comments: null: a 304, which costs no rate limit.
    async commentsSince(repo, since, etag) {
      const response = await send(
        `/repos/${repo}/issues/comments?sort=updated&direction=asc&per_page=100&since=${encodeURIComponent(since)}`,
        { headers: etag ? { 'If-None-Match': etag } : {} });
      if (response.status === 304) return { comments: null, etag };
      if (!response.ok) throw new Error(`GitHub API HTTP ${response.status}`);
      return { comments: await response.json(), etag: response.headers.get('etag') };
    },
    issue: (repo, number) => call(`/repos/${repo}/issues/${number}`),
    issueComments: (repo, number) => call(`/repos/${repo}/issues/${number}/comments?per_page=100`),
    // Posts a comment on an issue and returns its URL.
    comment: async (repo, number, body) => (await call(`/repos/${repo}/issues/${number}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body }),
    })).html_url,
  };
}
