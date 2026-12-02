import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { evaluateReport, renderSummary } from './check-api.mjs';

function report(severity = 'breaking', clients = []) {
  return { result: { summary: { total: 1, breaking: severity === 'breaking' ? 1 : 0, safe: severity === 'safe' ? 1 : 0 }, changes: [
    { severity, method: 'GET', path: '/users', message: 'Field removed', affected_clients: clients },
  ] } };
}
const client = { id: 1, name: 'Mobile', owner_name: 'Alex', owner_contact: 'alex@example.test' };
test('fails only for breaking changes with affected clients', () => {
  assert.equal(evaluateReport(report('breaking', [client])).failed, true);
  assert.equal(evaluateReport(report('breaking')).failed, false);
  assert.equal(evaluateReport(report('safe')).failed, false);
});
test('rejects missing impact arrays and inconsistent counts', () => {
  const invalid = report();
  delete invalid.result.changes[0].affected_clients;
  assert.throws(() => evaluateReport(invalid), /invalid report/);
  const badCounts = report();
  badCounts.result.summary.breaking = 0;
  assert.throws(() => evaluateReport(badCounts), /invalid report/);
});
test('job summary contains owners and escapes untrusted Markdown', () => {
  const value = report('breaking', [{ ...client, name: '<script>|[link](bad)\nhello' }]);
  const summary = renderSummary(value, evaluateReport(value));
  assert.match(summary, /Alex/);
  assert.match(summary, /alex@example/);
  assert.ok(summary.includes('&lt;script&gt;\\|\\[link\\]\\(bad\\) hello'));
});

test('CLI uploads authenticated JSON and returns real exit codes with a summary', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'breakcheck-ci-'));
  const key = 'bc_' + 'a'.repeat(64);
  let status = 200;
  let response = report('breaking', [client]);
  let requests = 0;
  const server = createServer(async (req, res) => {
    requests++;
    assert.equal(req.url, '/api/ci/check');
    assert.equal(req.headers.authorization, `Bearer ${key}`);
    let input = '';
    for await (const chunk of req) input += chunk;
    assert.deepEqual(JSON.parse(input), { from: 7, content: { openapi: '3.0.3', paths: {} } });
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(response));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const spec = join(directory, 'spec.json');
  const summary = join(directory, 'summary.md');
  await writeFile(spec, JSON.stringify({ openapi: '3.0.3', paths: {} }));
  const env = { ...process.env, BREAKCHECK_API_KEY: key, BREAKCHECK_URL: `http://127.0.0.1:${server.address().port}`, BREAKCHECK_SPEC: spec, BREAKCHECK_FROM: '7', GITHUB_STEP_SUMMARY: summary };
  async function run(overrides = {}) {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ['scripts/check-api.mjs'], { env: { ...env, ...overrides } });
      let output = '';
      child.stdout.on('data', chunk => { output += chunk; });
      child.stderr.on('data', chunk => { output += chunk; });
      child.on('error', reject);
      child.on('close', code => resolve({ code, output }));
    });
  }
  try {
    assert.equal((await run()).code, 1);
    assert.match(await readFile(summary, 'utf8'), /Mobile/);
    response = report('safe');
    assert.equal((await run()).code, 0);
    response = report('breaking');
    assert.equal((await run()).code, 0);
    response = report('breaking', [{ ...client, name: key }]);
    const reflected = await run();
    assert.equal(reflected.code, 1);
    assert.ok(!reflected.output.includes(key));
    assert.ok(!reflected.output.includes(key.replace('_', '\\_')));
    status = 401;
    response = { error: key };
    const unauthorized = await run();
    assert.equal(unauthorized.code, 2);
    assert.ok(!unauthorized.output.includes(key));
    status = 200;
    response = { result: {} };
    assert.equal((await run()).code, 2);
    const before = requests;
    for (const content of [{ openapi: 'banana', paths: {} }, { swagger: '2.0', paths: {} }, { openapi: '3.2.0', paths: {} }]) {
      await writeFile(spec, JSON.stringify(content));
      const invalidVersion = await run();
      assert.equal(invalidVersion.code, 2);
      assert.match(invalidVersion.output, /OpenAPI 3/);
    }
    await writeFile(spec, JSON.stringify({ openapi: '3.0.3', paths: {} }));
    assert.equal((await run({ BREAKCHECK_API_KEY: '' })).code, 2);
    assert.equal((await run({ BREAKCHECK_FROM: 'invalid' })).code, 2);
    assert.equal((await run({ BREAKCHECK_URL: 'http://example.com' })).code, 2);
    await writeFile(spec, 'not JSON');
    assert.equal((await run()).code, 2);
    assert.equal(requests, before);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  }
});
