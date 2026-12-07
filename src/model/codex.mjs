import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

function codexProcess({ bin, env = process.env, cwd = resolve('data', 'codex') }) {
  const npmScript = env.APPDATA && join(env.APPDATA, 'npm', 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
  const entry = bin || (process.platform === 'win32' && npmScript && existsSync(npmScript) ? npmScript : 'codex');
  const script = /\.[cm]?js$/i.test(entry);
  const executable = script ? process.execPath : entry;
  const prefix = script ? [resolve(entry)] : [];
  mkdirSync(cwd, { recursive: true });
  const childEnv = { ...env };
  for (const key of ['DISCORD_TOKEN', 'OPENAI_API_KEY', 'CODEX_API_KEY', 'OPENAI_BASE_URL', 'GEMINI_API_KEY']) delete childEnv[key];
  return { executable, prefix, options: { cwd, env: childEnv, windowsHide: true } };
}

export function createCodexRunner(config = {}) {
  const { executable, prefix, options } = codexProcess(config);
  return prompt => new Promise((accept, reject) => {
    const child = execFile(executable, [
      ...prefix, 'exec', '--skip-git-repo-check', '--ephemeral', '--ignore-user-config',
      '--sandbox', 'read-only', '-c', 'approval_policy="never"',
      '-c', 'forced_login_method="chatgpt"', '-c', 'web_search="disabled"',
      '-c', 'features.shell_tool=false', '-c', 'features.view_image=false', '-',
    ], { ...options, encoding: 'utf8', timeout: 90_000, maxBuffer: 256 * 1024 },
    (error, stdout) => {
      if (error) reject(new Error(`Codex CLI 執行失敗（${error.code ?? (error.killed ? '逾時' : '未知錯誤')}）`));
      else accept(stdout.trim());
    });
    child.stdin.on('error', reject);
    child.stdin.end(prompt, 'utf8');
  });
}

export function codexLimitSnapshot(result, now = Date.now()) {
  const rateLimits = result?.rateLimitsByLimitId?.codex ?? result?.rateLimits;
  const windows = [rateLimits?.primary, rateLimits?.secondary].filter(Boolean);
  if (!windows.length) throw new Error('Codex 未提供帳號額度視窗');
  const resetAt = Math.min(...windows.map(window => window.resetsAt * 1000)
    .filter(time => Number.isFinite(time) && time > now));
  return {
    resetAt: Number.isFinite(resetAt) ? resetAt : 0,
    cleared: !Number.isFinite(resetAt) && windows.every(window => window.usedPercent === 0),
    blocked: windows.some(window => window.usedPercent >= 100) || Boolean(rateLimits.rateLimitReachedType),
  };
}

export function createCodexLimitsReader(config = {}) {
  const { executable, prefix, options } = codexProcess(config);
  return () => new Promise((resolve, reject) => {
    const child = spawn(executable, [...prefix, 'app-server', '--listen', 'stdio://'], {
      ...options, stdio: ['pipe', 'pipe', 'ignore'],
    });
    const lines = createInterface({ input: child.stdout });
    const send = message => child.stdin.write(`${JSON.stringify(message)}\n`);
    let settled = false;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      lines.close();
      child.kill();
      if (error) reject(error);
      else resolve(result);
    };
    const timer = setTimeout(() => finish(new Error('Codex 額度查詢逾時')), 15_000);
    child.once('error', finish);
    child.stdin.once('error', finish);
    child.once('close', () => finish(new Error('Codex 額度查詢未完成')));
    lines.on('line', line => {
      try {
        const message = JSON.parse(line);
        if (message.id !== 0 && message.id !== 1) return;
        if (message.error) throw new Error('Codex App Server 無法讀取額度');
        if (message.id === 0) {
          send({ method: 'initialized', params: {} });
          send({ id: 1, method: 'account/rateLimits/read' });
        } else {
          finish(null, codexLimitSnapshot(message.result));
        }
      } catch (error) {
        finish(error);
      }
    });
    send({ id: 0, method: 'initialize', params: {
      clientInfo: { name: 'puabird', title: 'PUAbird', version: '1.0.0' },
    } });
  });
}
