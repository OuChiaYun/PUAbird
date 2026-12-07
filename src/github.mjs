// PUAbird's own GitHub account , used through the token in GITHUB_TOKEN.
// The account's password, 2FA and e-mail stay with the owner; the bot only holds the token.

// Returns null when no token is set, so the bot runs without GitHub.
export function createGitHub(token, request = fetch) {
  if (!token) return null;
  const call = async (path, options = {}) => {
    const response = await request(`https://api.github.com${path}`, {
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
  };
}
