import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { compareSpecs } from '@breakcheck/engine';
import { maxSpecBytes } from '@breakcheck/input';

const cli = fileURLToPath(new URL('../bin/breakcheck.js', import.meta.url));
const [before, after] = [1, 2].map(version =>
  fileURLToPath(new URL(`../../../samples/users-v${version}.json`, import.meta.url)));

function run(...args) {
  const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  if (result.error) throw result.error;
  return result;
}

async function tempFile(t, name, content) {
  const dir = await mkdtemp(join(tmpdir(), 'breakcheck-cli-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, name);
  await writeFile(file, content);
  return file;
}

test('sample JSON report equals the dashboard engine result even on policy failure', async () => {
  const files = await Promise.all([before, after].map(path => readFile(path, 'utf8')));
  const expected = compareSpecs(...files.map(content => JSON.parse(content)));
  const { status, stdout, stderr } = run('compare', before, after, '--fail-on', 'breaking', '--format', 'json');
  assert.equal(status, 1);
  assert.equal(stderr, '');
  assert.deepEqual(JSON.parse(stdout), expected);
  assert.deepEqual(expected.summary, { total: 2, breaking: 1, warning: 0, safe: 1 });
});

test('Markdown includes both sides of the sample rename', () => {
  const { status, stdout, stderr } = run('compare', '--format', 'markdown', '--', before, after);
  assert.equal(status, 1);
  assert.equal(stderr, '');
  assert.match(stdout, /1 breaking, 0 warnings, 1 safe/);
  assert.match(stdout, /GET \/users\/\{id\} response field id was removed/);
  assert.match(stdout, /response field userId was added/);
});

test('unchanged specs and safe additions pass with JSON and YAML in either position', async t => {
  const yaml = await tempFile(t, 'baseline spec.yaml', 'openapi: 3.1.0\npaths: {}\n');
  const added = run('compare', yaml, before, '--format', 'json');
  assert.equal(added.status, 0);
  assert.deepEqual(JSON.parse(added.stdout).summary, { total: 1, breaking: 0, warning: 0, safe: 1 });
  const removed = run('compare', before, yaml);
  assert.equal(removed.status, 1);
  assert.match(removed.stdout, /endpoint was removed/);
  const unchanged = run('compare', before, before);
  assert.equal(unchanged.status, 0);
  assert.match(unchanged.stdout, /0 breaking, 0 warnings, 0 safe/);
});

test('invalid usage exits 2 without a report', () => {
  for (const args of [
    [], ['upload', before, after], ['compare', before], ['compare', before, after, 'extra'],
    ['compare', before, after, '--format', 'xml'], ['compare', before, after, '--format'],
    ['compare', before, after, '--fail-on', 'affected'], ['compare', before, after, '--unknown'],
  ]) {
    const { status, stdout, stderr } = run(...args);
    assert.equal(status, 2);
    assert.equal(stdout, '');
    assert.match(stderr, /^BreakCheck: .+\n$/);
  }
});

test('input errors use the server messages and identify the offending file', async t => {
  for (const [content, message] of [
    ['openapi: [', 'Spec content must be valid JSON or YAML'],
    ['{"openapi":"3.0.3"}', 'Spec content must have an openapi string and a paths object'],
    ['openapi: 4.0.0\npaths: {}', 'Unsupported OpenAPI version. Use OpenAPI 3.0.x or 3.1.x.'],
    ['openapi: 3.1.0\npaths: &paths\n  /a: *paths', 'Spec content must be valid JSON or YAML'],
    [' '.repeat(maxSpecBytes + 1), 'Payload Too Large'],
  ]) {
    const file = await tempFile(t, 'bad.yml', content);
    const { status, stdout, stderr } = run('compare', before, file, '--format', 'json');
    assert.equal(status, 2);
    assert.equal(stdout, '');
    assert.equal(stderr.trim(), `BreakCheck: Current: ${message}`);
  }
  const missing = run('compare', before + '.missing', after);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /Baseline: .*ENOENT/);
  assert.equal(missing.stdout, '');
});

test('unresolvable schema references are input errors, independent of policy', async t => {
  const content = "openapi: 3.1.0\npaths:\n  /a:\n    $ref: '#/missing'\n";
  const file = await tempFile(t, 'missing.yml', content);
  const { status, stderr, stdout } = run('compare', file, after);
  assert.equal(status, 2);
  assert.equal(stdout, '');
  assert.match(stderr, /Local reference target does not exist/);
});

test('spec text cannot start a new Markdown line or close its code span', async t => {
  const doc = { openapi: '3.1.0', paths: { '/a`\n::warning::text': { get: { responses: {} } } } };
  const file = await tempFile(t, 'path.json', JSON.stringify(doc));
  const { status, stdout } = run('compare', file, before);
  assert.equal(status, 1);
  assert.match(stdout, /`` GET \/a` ::warning::text endpoint was removed ``/);
});

test('policy follows response guarantees, nullability and effective bounds', async t => {
  async function spec(field, required = true) {
    const schema = { properties: { id: field }, required: required ? ['id'] : [] };
    const response = { content: { 'application/json': { schema } } };
    return tempFile(t, 'users.json', JSON.stringify({
      openapi: '3.1.0', paths: { '/users': { get: { responses: { 200: response } } } },
    }));
  }
  const a = await spec({ type:'string' });
  const b = await spec({ type:['null','string'] });
  assert.equal(run('compare', a, b).status, 1);
  assert.equal(run('compare', b, a, '--fail-on','warning').status, 0);
  assert.equal(run('compare', a, await spec({ type:'string' }, false)).status, 1);
  assert.equal(run('compare', a, await spec({ type:'string', minLength:0 })).status, 0);
});
