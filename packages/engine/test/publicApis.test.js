import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const directory = new URL('./fixtures/public/', import.meta.url);
const runner = fileURLToPath(new URL('../scripts/compare-public.js', import.meta.url));

function compare(...files) {
  // An in-process timer cannot interrupt a stuck synchronous parser.
  const result = execFileSync(process.execPath, [runner, ...files], {
    encoding: 'utf8', timeout: 2000, killSignal: 'SIGKILL',
  });
  return JSON.parse(result);
}

for (const file of readdirSync(directory).filter(name => name.endsWith('.json'))) {
  test(`${file} resolves its references and compares cleanly against itself`, () => {
    assert.deepEqual(compare(file), { changes: [], summary: { total: 0, breaking: 0, warning: 0, safe: 0 } });
  });
}

test('GitHub REST API from 2022-11-28 to 2026-03-10 matches the reviewed report', () => {
  const snapshot = new URL('./snapshots/github-2022-to-2026.json', import.meta.url);
  const expected = JSON.parse(readFileSync(snapshot, 'utf8'));
  const actual = compare('github-2022-11-28.json', 'github-2026-03-10.json');
  assert.deepEqual(actual, expected);
});
