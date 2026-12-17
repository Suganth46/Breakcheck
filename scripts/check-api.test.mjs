import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { evaluateReport, renderSummary, runCheck, updatePullRequestComment } from './check-api.mjs';

function report(severity = 'breaking', clients = []) {
  return { result: { summary: { total: 1, breaking: severity === 'breaking' ? 1 : 0, warning: severity === 'warning' ? 1 : 0, safe: severity === 'safe' ? 1 : 0 }, changes: [
    { severity, method: 'GET', path: '/users', message: 'Field removed', affected_clients: clients },
  ] } };
}
const client = { id: 1, name: 'Mobile', owner_name: 'Alex', owner_contact: 'alex@example.test' };
test('breaking is the default and affected remains an explicit usage-based policy', () => {
  assert.equal(evaluateReport(report('breaking')).failed, true);
  assert.equal(evaluateReport(report('breaking', [client]), 'affected').failed, true);
  assert.equal(evaluateReport(report('breaking', [client])).failed, true);
  assert.equal(evaluateReport(report('breaking'), 'affected').failed, false);
  assert.equal(evaluateReport(report('safe')).failed, false);
});
test('strict policy fails every breaking change, including unmatched changes', () => {
  for (const clients of [[], [client]]) {
    assert.equal(evaluateReport(report('breaking', clients), 'breaking').failed, true);
    assert.equal(evaluateReport(report('safe', clients), 'breaking').failed, false);
  }
  const empty = { result: { summary: { total: 0, breaking: 0, safe: 0 }, changes: [] } };
  for (const policy of ['affected', 'breaking', 'warning']) {
    assert.equal(evaluateReport(empty, policy).failed, false);
  }
  for (const policy of ['', 'all', 'BREAKING', null]) {
    assert.throws(() => evaluateReport(report(), policy), /fail-on must be breaking, warning, affected or review/);
  }
});
test('summary explains the policy and unmatched strict failures', () => {
  const value = report();
  const strict = renderSummary(value, evaluateReport(value, 'breaking'));
  assert.match(strict, /Policy \(fail-on\): \*\*breaking\*\*/);
  assert.match(strict, /Failed: breaking changes detected/);
  assert.match(strict, /Field removed \(No matched app usage\)/);
  const affectedSummary = renderSummary(value, evaluateReport(value, 'affected'));
  assert.match(affectedSummary, /Policy \(fail-on\): \*\*affected\*\*/);
  assert.match(affectedSummary, /not proof of compatibility/);
  const safe = report('safe');
  assert.match(renderSummary(safe, evaluateReport(safe, 'breaking')), /Passed: no breaking changes detected/);
});
test('pull request report comments are created once and updated on later runs', async () => {
  const calls = [];
  let comment;
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    assert.equal(options.headers.Authorization, 'Bearer test-token');
    if (options.method === 'GET') return Response.json(comment ? [comment] : []);
    const body = JSON.parse(options.body).body;
    assert.match(body, /<!-- breakcheck-impact-report -->/);
    if (options.method === 'POST') {
      comment = { id: 42, user: { login: 'github-actions[bot]' }, body };
      return Response.json(comment, { status: 201 });
    }
    assert.equal(options.method, 'PATCH');
    comment.body = body;
    return Response.json(comment);
  };
  const env = {
    GITHUB_REPOSITORY: 'owner/repo',
    BREAKCHECK_PR_NUMBER: '23',
    BREAKCHECK_GITHUB_TOKEN: 'test-token',
  };

  assert.equal(await updatePullRequestComment('First report', env, fetchMock), 'created');
  assert.equal(await updatePullRequestComment('Updated report', env, fetchMock), 'updated');
  assert.deepEqual(calls.map(({ options }) => options.method), [
    'GET', 'POST', 'GET', 'PATCH',
  ]);
  assert.match(comment.body, /Updated report/);
  assert.equal(new Set(calls.map(({ url }) => url.split('?')[0])).size, 2);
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

test('CLI uploads authenticated JSON and YAML and returns real exit codes with a summary', async () => {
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
    const body = JSON.parse(input);
    assert.equal(body.from, 7);
    if (typeof body.content === 'string') {
      assert.equal(body.content, yamlContent);
    } else {
      assert.deepEqual(body.content, { openapi: '3.0.3', paths: {} });
    }
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(response));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const spec = join(directory, 'spec.json');
  const yamlSpec = join(directory, 'spec.yaml');
  const yamlContent = 'openapi: "3.0.3"\npaths: {}\n';
  const summary = join(directory, 'summary.md');
  await writeFile(spec, JSON.stringify({ openapi: '3.0.3', paths: {} }));
  await writeFile(yamlSpec, yamlContent);
  const env = { ...process.env, BREAKCHECK_API_KEY: key, BREAKCHECK_URL: `http://127.0.0.1:${server.address().port}`, BREAKCHECK_SPEC: spec, BREAKCHECK_FROM: '7', BREAKCHECK_FAIL_ON: undefined, GITHUB_STEP_SUMMARY: summary };
  async function run(overrides = {}, args = []) {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ['scripts/check-api.mjs', ...args], { env: { ...env, ...overrides } });
      let output = '';
      child.stdout.on('data', chunk => { output += chunk; });
      child.stderr.on('data', chunk => { output += chunk; });
      child.on('error', reject);
      child.on('close', code => resolve({ code, output }));
    });
  }
  try {
    const failing = await run({ BREAKCHECK_SPEC_PATH: 'specs/users.json', BREAKCHECK_PR_NUMBER: '42', BREAKCHECK_GITHUB_TOKEN: '' });
    assert.equal(failing.code, 1);
    assert.match(failing.output, /^::error file=specs\/users.json::Field removed$/m);
    assert.match(await readFile(summary, 'utf8'), /Mobile/);
    assert.equal((await run({ BREAKCHECK_FAIL_ON: 'breaking' })).code, 1);
    response = report('safe');
    assert.equal((await run()).code, 0);
    assert.equal((await run({ BREAKCHECK_FAIL_ON: 'breaking' })).code, 0);
    response = report('warning', [client]);
    const advisory = await run();
    assert.equal(advisory.code, 0);
    assert.match(advisory.output, /^::warning /m);
    assert.match(advisory.output, /0 breaking, 1 warning, 0 safe/);
    const block = await run({}, ['--fail-on', 'warning']);
    assert.equal(block.code, 1);
    assert.match(block.output, /^::error /m);
    assert.equal((await run({ BREAKCHECK_FAIL_ON: 'warning' })).code, 1);
    response = report('breaking');
    const warning = await run({ BREAKCHECK_SPEC_PATH: 'specs/users.json', BREAKCHECK_FAIL_ON: 'affected' });
    assert.equal(warning.code, 0);
    assert.match(warning.output, /^::warning file=specs\/users.json::Field removed$/m);
    const strict = await run({ BREAKCHECK_FAIL_ON: 'breaking' });
    assert.equal(strict.code, 1);
    assert.match(strict.output, /No matched app usage/);
    assert.match(await readFile(summary, 'utf8'), /Policy \(fail-on\): \*\*breaking\*\*/);
    assert.equal((await run({}, ['--fail-on', 'breaking'])).code, 1);
    assert.equal((await run({ BREAKCHECK_FAIL_ON: 'breaking' }, ['--fail-on', 'affected'])).code, 0);
    response = report('breaking', [{ ...client, name: key }]);
    const reflected = await run();
    assert.equal(reflected.code, 1);
    assert.ok(!reflected.output.includes(key));
    assert.ok(!reflected.output.includes(key.replace('_', '\\_')));
    response = report('breaking', [client]);
    const yamlResult = await run({ BREAKCHECK_SPEC: yamlSpec });
    assert.equal(yamlResult.code, 1);
    assert.match(yamlResult.output, /Field removed/);
    status = 401;
    response = { error: key };
    const unauthorized = await run();
    assert.equal(unauthorized.code, 2);
    assert.ok(!unauthorized.output.includes(key));
    status = 200;
    response = { result: {} };
    assert.equal((await run()).code, 2);
    assert.equal((await run({ BREAKCHECK_FAIL_ON: 'breaking' })).code, 2);
    const before = requests;
    for (const policy of ['', 'all', 'BREAKING']) {
      assert.equal((await run({ BREAKCHECK_FAIL_ON: policy })).code, 2);
    }
    for (const args of [['--fail-on'], ['--fail-on', 'all'], ['--unknown', 'breaking'], ['--fail-on', 'breaking', 'extra']]) {
      assert.equal((await run({}, args)).code, 2);
    }
    for (const content of [{ openapi: 'banana', paths: {} }, { swagger: '1.2', paths: {} }, { openapi: '3.2.0', paths: {} }]) {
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

test('unavailable comment permissions do not replace the summary or change the policy result', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'breakcheck-comment-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const env = {
    BREAKCHECK_URL: 'https://api.example.test',
    BREAKCHECK_API_KEY: 'bc_' + 'a'.repeat(64),
    BREAKCHECK_SPEC: 'samples/users-v2.json',
    BREAKCHECK_SPEC_PATH: 'samples/users-v2.json',
    BREAKCHECK_DASHBOARD_URL: 'https://dashboard.example.test',
    BREAKCHECK_PR_NUMBER: '42',
    GITHUB_REPOSITORY: 'example/repo',
    GITHUB_STEP_SUMMARY: join(dir, 'summary.md'),
  };
  const log = t.mock.method(console, 'log', () => {});
  const warn = t.mock.method(console, 'warn', () => {});
  const calls = [];
  let result = report('safe');
  const request = async (url, options) => {
    if (url instanceof URL && url.hostname === 'api.example.test') {
      assert.equal(JSON.parse(options.body).save_report, true);
      return Response.json({ ...result, project_id: 2, comparison_id: 9 });
    }
    calls.push(options.method);
    if (options.method === 'GET') return Response.json([]);
    return new Response(null, { status: 403 });
  };

  assert.equal(await runCheck(env, [], request), 0);
  assert.deepEqual(calls, []);
  env.BREAKCHECK_GITHUB_TOKEN = 'read-only-test-token';
  assert.equal(await runCheck(env, [], request), 0);
  result = report('breaking', [client]);
  assert.equal(await runCheck(env, [], request), 1);
  assert.deepEqual(calls, ['GET', 'POST', 'GET', 'POST']);
  assert.equal(warn.mock.callCount(), 2);
  assert.equal(log.mock.calls.filter(call => call.arguments[0].startsWith('::error ')).length, 1);
  const summary = await readFile(env.GITHUB_STEP_SUMMARY, 'utf8');
  assert.equal(summary.match(/## BreakCheck/g).length, 3);
  assert.ok(summary.includes('https://dashboard.example.test/projects/2?tab=compare&report=9'));
  assert.match(summary, /Mobile/);
  assert.doesNotMatch(summary, /403|test-token/);
});

test('warning threshold includes breaks and never treats matched warnings as breaks', () => {
  const warning = report('warning', [client]);
  assert.equal(evaluateReport(warning).failed, false);
  assert.equal(evaluateReport(warning, 'warning').failed, true);
  assert.equal(evaluateReport(report('breaking'), 'warning').failed, true);
  assert.equal(evaluateReport(report('safe'), 'warning').failed, false);
  const affected = evaluateReport(warning, 'affected');
  assert.equal(affected.failed, false);
  assert.deepEqual(affected.clients, [client]);
  assert.doesNotMatch(renderSummary(warning, affected), /without matched app usage/);
  delete warning.result.summary.warning;
  assert.throws(() => evaluateReport(warning), /invalid report/);
  const old = report('safe');
  delete old.result.summary.warning;
  assert.equal(evaluateReport(old).counts.warning, 0);
  old.result.summary.warning = 1;
  assert.throws(() => evaluateReport(old), /invalid report/);
});

test('review policy falls back to blocking breaks without fresh coverage', () => {
  const value = report();
  assert.ok(evaluateReport(value, 'review').failed);
  value.result.coverage = [];
  assert.ok(evaluateReport(value, 'review').failed);
  const row = { name:'Admin', state:'reviewed', fresh:true, source:'manual', revision:'2' };
  value.result.coverage = [row];
  assert.equal(evaluateReport(value, 'review').failed, false);
  row.state = 'unknown';
  row.fresh = false;
  const decision = evaluateReport(value, 'review');
  assert.ok(decision.failed);
  assert.match(renderSummary(value, decision), /Admin — unknown/);
  assert.equal(evaluateReport(value, 'affected').failed, false);
  assert.equal(evaluateReport(report('safe'), 'review').failed, false);
});
