// Settings from .env. Throws at startup when a required value is missing.
const { DISCORD_TOKEN, DISCORD_THREAD_ID, OPENAI_API_KEY, BIRD_BACKEND, OPENAI_MODEL, CODEX_BIN, GITHUB_TOKEN, GITHUB_REPO } = process.env;

export const token = DISCORD_TOKEN;
// Thread IDs, comma separated; they may come from different servers.
export const channelIds = (DISCORD_THREAD_ID ?? '').split(',').map(id => id.trim());
// codex: the Codex CLI signed in with ChatGPT; openai: the OpenAI API.
export const backend = BIRD_BACKEND || 'codex';
export const key = OPENAI_API_KEY;
export const model = OPENAI_MODEL || 'gpt-5.4-mini';
export const codexBin = CODEX_BIN;
// Optional: the token of PUAbird's GitHub account .
export const githubToken = GITHUB_TOKEN;
// The repository PUAbird opens issues in, as owner/name. Issues are off when it is empty.
export const githubRepo = (GITHUB_REPO ?? '').trim();

if (githubRepo && !/^[\w.-]+\/[\w.-]+$/.test(githubRepo)) throw new Error('GITHUB_REPO 格式是 owner/name');

if (!token || channelIds.some(id => !/^\d{17,20}$/.test(id))) {
  throw new Error('請在 .env 填入 DISCORD_TOKEN 和 DISCORD_THREAD_ID，多個討論串 ID 用逗號分隔');
}
if (!['codex', 'openai'].includes(backend)) throw new Error('BIRD_BACKEND 可用 codex 或 openai');
if (backend === 'openai' && !key) throw new Error('openai 需填 OPENAI_API_KEY');
