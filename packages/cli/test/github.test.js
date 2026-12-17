import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { annotations, renderSummary } from '../src/github.mjs';

const change = {
  method: 'GET', path: '/users/{id}', severity: 'breaking', message: 'Response field id was removed',
};
const source = 'paths:\n  /users/{id}:\n    get:\n      responses: {}\n';
const decision = { failOn: 'breaking', failed: true, clients: [] };

test('standalone GitHub output writes a complete summary before failing the policy without credentials', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'breakcheck-summary-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, 'summary.md');
  const cli = fileURLToPath(new URL('../bin/breakcheck.js', import.meta.url));
  const cwd = fileURLToPath(new URL('../../../', import.meta.url));
  const run = current => spawnSync(process.execPath, [
    cli, 'compare', '--format', 'github', '--', 'samples/users-v1.json', current,
  ], { cwd, encoding: 'utf8', env: { GITHUB_STEP_SUMMARY: file } });

  const unchanged = run('samples/users-v1.json');
  assert.equal(unchanged.status, 0);
  assert.doesNotMatch(unchanged.stdout, /^::/m);
  const renamed = run('samples/users-v2.json');
  assert.equal(renamed.status, 1);
  assert.match(renamed.stdout, /^::error file=samples\/users-v2.json,line=9::GET .*id was removed$/m);
  const summary = await readFile(file, 'utf8');
  assert.match(summary, /0 breaking, 0 warnings, 0 safe/);
  assert.match(summary, /1 breaking, 0 warnings, 1 safe/);
  assert.match(summary, /\| Severity \| Operation \| Change \|/);
  assert.match(summary, /\| breaking \| .*id was removed/);
  assert.match(summary, /\| safe \| .*userId was added/);
  assert.doesNotMatch(summary, /^::/m);
});

test('YAML annotations prioritize failures and use the path or file when an operation is gone', () => {
  const changes = [
    { ...change, affected_clients: [] },
    { ...change, method: 'POST', affected_clients: [{ id: 1 }] },
    { ...change, path: '/removed', affected_clients: [{ id: 1 }] },
    { ...change, severity: 'safe' },
  ];
  assert.deepEqual(annotations({ changes }, 'affected', 'api.yml', source), [
    `::error file=api.yml,line=2::${change.message}`,
    `::error file=api.yml::${change.message}`,
    `::warning file=api.yml,line=3::${change.message}`,
  ]);
});

test('caps changes, app rows and annotations with exact omission counts', () => {
  const clients = Array.from({ length: 12 }, (_, id) => ({ id, name: 'Mobile', owner_name: 'Owner', owner_contact: 'Contact' }));
  const changes = [
    ...Array.from({ length: 10 }, () => ({ ...change, severity: 'safe' })),
    ...Array.from({ length: 15 }, () => ({ ...change, affected_clients: clients })),
  ];
  const result = { changes, summary: { breaking: 15, safe: 10 } };
  const output = renderSummary({ result }, { ...decision, clients });
  assert.equal(output.match(/^\| breaking \|/gm).length, 15);
  assert.equal(output.match(/^\| safe \|/gm).length, 5);
  assert.equal(output.match(/^\| Mobile \| Owner \| Contact \|$/gm).length, 10);
  assert.match(output, /and 2 more/);
  assert.match(output, /Change rows omitted: 5/);
  assert.match(output, /App rows omitted: 2/);
  assert.match(output, /Annotations omitted: 5/);
  assert.equal(annotations(result, 'breaking', 'spec.yaml', source).length, 10);
});

test('untrusted names cannot inject Markdown rows or workflow commands', () => {
  const message = '100% | <b>\r\n::error::extra';
  const result = { changes: [{ ...change, message }], summary: { breaking: 1, safe: 0 } };
  const summary = renderSummary({ result }, decision);
  assert.ok(summary.includes('100% \\| &lt;b&gt; ::error::extra'));
  assert.doesNotMatch(summary, /^::/m);
  assert.deepEqual(annotations(result, 'breaking', 'dir/a:b,%\n.yml', source), [
    '::error file=dir/a%3Ab%2C%25%0A.yml,line=3::100%25 | <b>%0D%0A::error::extra',
  ]);
});

test('report-only mode preserves the breaking change and still fails on invalid input', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'breakcheck-outputs-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const output = join(directory, 'outputs');
  const cli = fileURLToPath(new URL('../bin/breakcheck.js', import.meta.url));
  const cwd = fileURLToPath(new URL('../../../', import.meta.url));
  const run = spec => spawnSync(process.execPath, [
    cli, 'compare', '--format', 'github', '--fail-on', 'never', '--', 'samples/users-v1.json', spec,
  ], { cwd, encoding: 'utf8', env: { GITHUB_OUTPUT: output, RUNNER_TEMP: directory } });

  const result = run('samples/users-v2.json');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Report only/);
  assert.match(result.stdout, /^::warning .*id was removed$/m);
  assert.doesNotMatch(result.stdout, /::error|registered app/);
  const lines = (await readFile(output, 'utf8')).trim().split('\n');
  const outputs = Object.fromEntries(lines.map(line => line.split(/=(.*)/s)));
  assert.equal(outputs['breaking-count'], '1');
  assert.equal(outputs['warning-count'], '0');
  assert.equal(outputs['safe-count'], '1');
  const report = JSON.parse(await readFile(outputs['report-path'], 'utf8'));
  assert.deepEqual(report.summary, { total: 2, breaking: 1, warning: 0, safe: 1 });
  assert.equal(run('samples/missing.json').status, 2);
});

test('report-only summaries identify the policy and retain the original severity', () => {
  const result = { changes: [change], summary: { breaking: 1, safe: 0 } };
  const summary = renderSummary({ result }, { ...decision, failOn: 'never', failed: false });
  assert.match(summary, /Report only: changes do not fail this check/);
  assert.match(summary, /Policy \(fail-on\): \*\*never\*\*/);
  assert.match(summary, /^\| breaking \| .*id was removed/m);
  assert.doesNotMatch(summary, /without matched app usage/);
});

test('JSON report-only mode changes the exit code and preserves the comparison', () => {
  const cli = fileURLToPath(new URL('../bin/breakcheck.js', import.meta.url));
  const cwd = fileURLToPath(new URL('../../../', import.meta.url));
  const run = policy => spawnSync(process.execPath, [
    cli, 'compare', 'samples/users-v1.json', 'samples/users-v2.json', '--format', 'json', '--fail-on', policy,
  ], { cwd, encoding: 'utf8', env: {}, timeout: 5000 });

  const strict = run('breaking');
  const advisory = run('never');
  assert.equal(strict.status, 1, strict.stderr || strict.error?.message);
  assert.equal(advisory.status, 0, advisory.stderr || advisory.error?.message);
  const report = JSON.parse(advisory.stdout);
  assert.deepEqual(report, JSON.parse(strict.stdout));
  assert.equal(report.summary.breaking, 1);

  const invalid = run('affected');
  assert.equal(invalid.status, 2, invalid.stderr || invalid.error?.message);
  assert.match(invalid.stderr, /fail-on must be breaking, warning or never/);
  assert.equal(invalid.stdout, '');
});

test('warnings stay below breaks and follow the policy even with matching apps', () => {
  const warning = { ...change, severity: 'warning', message: 'Review status', affected_clients: [{ id: 1 }] };
  const result = { changes: [warning, change] };
  for (const policy of ['breaking', 'warning', 'affected', 'never']) {
    const commands = annotations(result, policy, 'spec.yaml', source);
    assert.ok(commands[0].endsWith(change.message));
    assert.ok(commands[1].startsWith(policy === 'warning' ? '::error ' : '::warning '));
    assert.ok(commands[1].endsWith(warning.message));
  }
});
