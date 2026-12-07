// Calling the model: the Codex CLI or the OpenAI Responses API, plus cleaning up its answer.
import { MESSAGE_LIMIT } from '../db/budget.mjs';
import { commandInstructions, parseCommand } from '../intent.mjs';
import { instructions } from '../persona/index.mjs';
import { bannedIn } from '../persona/words.mjs';
import { taipeiDayAt } from '../time.mjs';

// Only chat where a member @-mentions PUAbird counts toward MESSAGE_LIMIT. Daily replies,
// roll calls, comebacks, leaderboard summaries, goal reminders and unprompted remarks are free.
export const BUDGETED_TASK = '被標註聊天';
// Tasks whose answer is long: [character limit, output tokens]. Others get 400 characters.
const LONG_TASKS = { [BUDGETED_TASK]: [1800, 850], 'GitHub issue 回覆': [1800, 900] };

// Returns bird(task, context), which writes PUAbird's line, and bird.command(context), which
// reads which slash command an @PUAbird message means (null when it is just chat).
export function createBird({ backend, key, model, request = fetch, runCodex }) {
  const runCli = backend === 'codex' ? runCodex : undefined;
  if (backend !== 'openai' && !runCli) throw new Error(`缺少 ${backend} CLI 執行設定`);
  const run = async (system, input, maxTokens) => {
    if (runCli) return runCli(`${system}\n\n聊天資料（JSON）\n${input}`);
    const response = await request('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        instructions: system,
        input,
        max_output_tokens: maxTokens,
        reasoning: { effort: 'none' },
        store: false,
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`OpenAI API HTTP ${response.status}`);
    const result = await response.json();
    return result.output?.flatMap(item => item.content ?? [])
      .filter(item => item.type === 'output_text').map(item => item.text).join('').trim();
  };
  // A line with a banned word gets one rewrite. If the rewrite still has one, the caller's
  // fixed fallback line is used instead; long answers (chat, GitHub replies) keep the rewrite.
  const bird = async (task, context) => {
    const input = JSON.stringify({ task, ...context });
    const maxTokens = LONG_TASKS[task]?.[1] ?? 400;
    const line = cleanLine(task, await run(instructions, input, maxTokens));
    const banned = line && !/^ANSWER\s/.test(line) ? bannedIn(line) : [];
    if (!banned.length) return line;
    const retry = cleanLine(task, await run(`${instructions}
上一版回覆用了不能用的詞：${banned.join('、')}。整句重寫，換一個說法，不要用這些詞，也不要換成同類的職場腔或 AI 腔。`, input, maxTokens));
    if (retry && bannedIn(retry).length && !LONG_TASKS[task]) throw new Error(`模型一直用禁用詞：${bannedIn(retry).join('、')}`);
    return retry;
  };
  bird.command = async context => parseCommand(await run(commandInstructions, JSON.stringify(context), 200));
  return bird;
}

export async function generateWithBudget(budget, generate, task, context, now = Date.now(),
  budgetKey = taipeiDayAt(now), limit = MESSAGE_LIMIT) {
  if (!budget.reserve(budgetKey, limit)) return null;
  let line;
  try {
    line = await generate(task, context);
    return line;
  } finally {
    if (!line) budget.release(budgetKey);
  }
}

export function parseMentionReply(line) {
  const match = /^(ANSWER|BANTER)\s*\r?\n([\s\S]+)$/.exec(line);
  return {
    banter: match?.[1] === 'BANTER',
    content: (match?.[2] ?? line).trim(),
  };
}

function cleanLine(task, line) {
  if (!line?.trim()) throw new Error('模型沒有傳回台詞');
  if (/^PASS[.!。]?$/i.test(line.trim())) {
    if (task === '主動插話') return null;
    throw new Error('模型略過了指定回覆');
  }
  const limit = LONG_TASKS[task]?.[0] ?? 400;
  const content = line.trim().replaceAll(/https?:\/\/\S+|discord\.gg\/\S+/gi, '[連結]');
  if (task === BUDGETED_TASK) return content.slice(0, limit);
  // GitHub replies keep @ inside code blocks (decorators, emails in code) but tag no one in the text.
  if (task === 'GitHub issue 回覆') {
    return content.split(/(```[\s\S]*?```)/).map(part => part.startsWith('```') ? part : part.replaceAll('@', '＠'))
      .join('').slice(0, limit);
  }
  return content.replaceAll('@', '＠').slice(0, limit);
}
