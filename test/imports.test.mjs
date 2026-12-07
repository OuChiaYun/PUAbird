// Every function a module calls from another module in src/ must be imported or defined there.
// A missing import only fails when that line runs, so it can slip past the other tests.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const root = new URL('../src/', import.meta.url);

function sources(dir = root.pathname.replace(/^\/(\w:)/, '$1')) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return entry.name.endsWith('.mjs') ? [path] : [];
  });
}

function code(path) {
  return readFileSync(path, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '')
    .replace(/'(?:\\.|[^'\\\n])*'/g, "''")
    .replace(/"(?:\\.|[^"\\\n])*"/g, '""');
}

test('src 裡每個呼叫到的專案函式都有 import 或在同檔定義', () => {
  const files = sources();
  const exported = new Set(files.flatMap(path =>
    Array.from(code(path).matchAll(/export\s+(?:async\s+)?(?:function\s*\*?|const|let)\s+(\w+)/g), match => match[1])));
  const missing = [];
  for (const path of files) {
    const text = code(path);
    const known = new Set([
      ...Array.from(text.matchAll(/import\s*\{([^}]+)\}/g))
        .flatMap(match => match[1].split(',').map(name => name.trim().split(/\s+as\s+/).at(-1))),
      ...Array.from(text.matchAll(/\b(?:function\s*\*?|const|let|var)\s+(\w+)/g), match => match[1]),
    ]);
    for (const [, name] of text.matchAll(/(?<![\w$])(?<![^.]\.)(\w+)\s*\(/g)) {
      if (exported.has(name) && !known.has(name)) missing.push(`${path}: ${name}`);
    }
  }
  assert.deepEqual([...new Set(missing)], []);
});
