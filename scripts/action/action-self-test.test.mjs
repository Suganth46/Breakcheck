import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse } from 'yaml';

const root = fileURLToPath(new URL('../../', import.meta.url));
const v1 = 'samples/users-v1.json';
const v2 = 'samples/users-v2.json';
const missingSpec = 'samples/missing.json';

async function scratch(t) {
  const directory = await mkdtemp(join(tmpdir(), 'breakcheck-action-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test('the JavaScript action preserves statuses and keeps each comparison report available', async t => {
  const directory = await scratch(t);
  const action = parse(await readFile(new URL('../../action.yml', import.meta.url), 'utf8'));
  assert.equal(action.runs.using, 'node24');

  async function compare(name, baseline, spec, status, inputs = {}) {
    const values = { baseline, spec, ...inputs };
    const env = Object.fromEntries(Object.entries(values).map(([key,value]) =>
      ['INPUT_' + key.toUpperCase(), value]));
    const output = join(directory, name);
    const result = spawnSync(process.execPath, [join(root, action.runs.main)], {
      cwd: root,
      encoding: 'utf8',
      timeout: 5000,
      env: {
        PATH: process.env.PATH,
        ...env,
        GITHUB_ACTION_PATH: root,
        GITHUB_OUTPUT: output,
        RUNNER_TEMP: directory,
      },
    });
    assert.equal(result.status, status, result.stderr || result.error?.message);
    const entries = (await readFile(output, 'utf8')).trim().split('\n');
    const outputs = Object.fromEntries(entries.map(line => line.split(/=(.*)/s)));
    assert.equal(outputs['exit-code'], String(status));
    return outputs;
  }

  const breaking = await compare('breaking', v1, v2, 1);
  // Exercise the shell input boundary with a real file whose name contains spaces.
  const spacedSpec = join(directory, 'users current.json');
  await writeFile(spacedSpec, await readFile(join(root, v1)));
  const safe = await compare('safe', 'samples/users-empty.json', spacedSpec, 0);
  const statuses = ['samples/status-v1.yaml', 'samples/status-v2.yaml'];
  const allowed = await compare('warning_default', ...statuses, 0);
  const blocked = await compare('warning_strict', ...statuses, 1, { 'fail-on': 'warning' });
  for (const outputs of [allowed, blocked]) {
    assert.equal(outputs['warning-count'], '1');
    assert.equal(outputs['breaking-count'], '0');
    assert.equal(outputs['safe-count'], '0');
  }
  const rejected = await compare('missing', missingSpec, v2, 2, { 'fail-on': 'never' });
  const skipped = await compare('first_run', missingSpec, v2, 0, { 'on-missing-baseline': 'notice' });

  const reportPaths = [breaking, safe, skipped].map(outputs => outputs['report-path']);
  assert.equal(new Set(reportPaths).size, reportPaths.length);
  for (const [outputs, breakingCount] of [[breaking, 1], [safe, 0]]) {
    assert.equal(outputs['breaking-count'], String(breakingCount));
    assert.equal(outputs['warning-count'], '0');
    assert.equal(outputs['safe-count'], '1');
    const report = JSON.parse(await readFile(outputs['report-path'], 'utf8'));
    assert.deepEqual(report.summary, { total: breakingCount + 1, breaking: breakingCount, warning: 0, safe: 1 });
  }
  assert.deepEqual(rejected, { 'exit-code': '2' });
  assert.deepEqual(Object.keys(skipped).sort(), ['exit-code', 'report-path']);
  const skipReport = JSON.parse(await readFile(skipped['report-path'], 'utf8'));
  assert.equal(skipReport.skipped, true);
  assert.match(skipReport.message, /local file not found/i);
});

test('the workflow verifier rejects masked failures and reports with incorrect change details', async t => {
  const directory = await scratch(t);
  const breakingReport = {
    summary: { total: 2, breaking: 1, warning: 0, safe: 1 },
    changes: [
      { type: 'field_removed', severity: 'breaking', field: 'id' },
      { type: 'field_added', severity: 'safe', field: 'userId' },
    ],
  };
  const safeReport = {
    summary: { total: 1, breaking: 0, warning: 0, safe: 1 },
    changes: [{ type: 'endpoint_added', severity: 'safe', field: null }],
  };
  const warningReport = {
    summary: { total: 1, breaking: 0, warning: 1, safe: 0 },
    changes: [{ type: 'response_added', severity: 'warning', field: '$' }],
  };
  const [breakingPath, safePath, warningPath, skipPath] = await Promise.all([
    ['breaking', breakingReport], ['safe', safeReport], ['warning', warningReport],
    ['skipped', { skipped: true, message: 'Comparison skipped. Local file not found.' }],
  ].map(async ([name, report]) => {
    const path = join(directory, name + '.json');
    await writeFile(path, JSON.stringify(report));
    return path;
  }));

  const comparison = (code, count, path, warning = 0) => ({
    outcome: code === 0 ? 'success' : 'failure',
    conclusion: 'success',
    outputs: {
      'exit-code': String(code), 'breaking-count': String(count),
      'warning-count': String(warning), 'safe-count': warning ? '0' : '1', 'report-path': path,
    },
  });
  const steps = {
    breaking: comparison(1, 1, breakingPath),
    safe: comparison(0, 0, safePath),
    warning_default: comparison(0, 0, warningPath, 1),
    warning_strict: comparison(1, 0, warningPath, 1),
    advisory: comparison(0, 1, breakingPath),
    git: comparison(1, 1, breakingPath),
    artifact: comparison(1, 1, breakingPath),
    missing: { outcome: 'failure', conclusion: 'success', outputs: { 'exit-code': '2' } },
    first_run: { outcome: 'success', outputs: { 'exit-code': '0', 'report-path': skipPath } },
  };
  const run = overrides => spawnSync(process.execPath, ['scripts/action/assert-action.mjs'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 5000,
    env: { STEPS: JSON.stringify({ ...steps, ...overrides }) },
  });
  const valid = run();
  assert.equal(valid.status, 0, valid.stderr || valid.error?.message);

  const maskedFailure = run({ breaking: { ...steps.breaking, outcome: 'success' } });
  assert.equal(maskedFailure.status, 1);
  assert.match(maskedFailure.stderr, /breaking outcome/);

  const unexpectedReport = run({ missing: {
    ...steps.missing, outputs: { ...steps.missing.outputs, 'report-path': skipPath },
  } });
  assert.equal(unexpectedReport.status, 1);
  assert.match(unexpectedReport.stderr, /Input errors must not produce a comparison/);

  // Keep the counts correct so this catches false positives from checking counts alone.
  breakingReport.changes[0].field = 'email';
  await writeFile(breakingPath, JSON.stringify(breakingReport));
  const wrongChange = run();
  assert.equal(wrongChange.status, 1);
  assert.match(wrongChange.stderr, /breaking changes/);
});

test('a separate repository can compare against its own Git history using only the distributed action', async t => {
  const directory = await scratch(t);
  const actionPath = join(directory, 'installed action');
  const consumer = join(directory, 'consumer');
  await mkdir(consumer);
  await mkdir(actionPath);
  await cp(join(root, 'dist'), join(actionPath, 'dist'), { recursive: true });
  await cp(join(root, 'action.yml'), join(actionPath, 'action.yml'));
  const action = parse(await readFile(join(actionPath, 'action.yml'), 'utf8'));
  assert.equal(action.runs.using, 'node24');

  function git(...args) {
    const result = spawnSync('git', args, { cwd: consumer, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  }
  git('init', '-q');
  await cp(join(root, 'samples/enum-v1.yaml'), join(consumer, 'api.yaml'));
  git('add', 'api.yaml');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-qm', 'Baseline');
  await cp(join(root, 'samples/enum-v2.yaml'), join(consumer, 'api.yaml'));

  const output = join(directory, 'outputs');
  const result = spawnSync(process.execPath, [join(actionPath, action.runs.main)], {
    cwd: consumer, encoding: 'utf8', timeout: 5000,
    env: {
      PATH: process.env.PATH, RUNNER_TEMP: directory,
      GITHUB_ACTION_PATH: actionPath, GITHUB_OUTPUT: output,
      INPUT_SPEC: 'api.yaml', INPUT_BASELINE: 'git:HEAD:api.yaml', 'INPUT_FAIL-ON': 'never',
    },
  });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  const values = await readFile(output, 'utf8');
  assert.match(values, /^breaking-count=1$/m);
  assert.match(values, /^warning-count=1$/m);
  assert.match(values, /^safe-count=2$/m);
  assert.match(values, /^exit-code=0$/m);
});

test('connected mode sends the selected spec and baseline to the configured API', async t => {
  const directory = await scratch(t);
  const mock = join(directory, 'mock.mjs');
  await writeFile(mock, `
    import assert from 'node:assert/strict';
    globalThis.fetch = async (url, request) => {
      assert.equal(url.href, 'https://api.example.test/api/ci/check');
      assert.equal(request.headers.Authorization, 'Bearer fixture-key');
      const body = JSON.parse(request.body);
      assert.equal(body.from, 42);
      assert.ok(JSON.parse(body.content).openapi);
      return Response.json({ result: { changes: [], summary: { total: 0, breaking: 0, warning: 0, safe: 0 } } });
    };
  `);
  const result = spawnSync(process.execPath, ['--import', pathToFileURL(mock).href, 'dist/breakcheck.mjs'], {
    cwd: root, encoding: 'utf8', timeout: 5000,
    env: { INPUT_SPEC: v1, INPUT_BASELINE: '42', RUNNER_TEMP: directory,
      'INPUT_API-KEY': 'fixture-key', 'INPUT_API-URL': 'https://api.example.test' },
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /::add-mask::fixture-key/);
  assert.doesNotMatch(result.stdout.replace('::add-mask::fixture-key', ''), /fixture-key/);
});

test('consumer PR cannot remove a match by changing its usage file', async t => {
  const cwd = await scratch(t);
  function git(...args) {
    const result = spawnSync('git', args, { cwd, encoding:'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  }
  git('init', '-q');
  await cp(join(root,'samples'), join(cwd,'samples'), {recursive:true});
  const usage = join(cwd, 'samples/usage.yaml');
  const revision = process.env.TESTED_COMMIT || process.env.GITHUB_SHA || 'b'.repeat(40);
  const sample = spawnSync(process.execPath, ['examples/replay-pr.mjs'], {
    cwd:root, encoding:'utf8', env:{ GITHUB_SHA:revision, GITHUB_REPOSITORY:process.env.GITHUB_REPOSITORY || 'example/mobile' },
  });
  assert.equal(sample.status, 0, sample.stderr);
  const { manifest, evidence } = JSON.parse(sample.stdout);
  const replay = join(cwd, 'replay.json');
  await writeFile(replay, JSON.stringify(evidence));
  await writeFile(usage, JSON.stringify(manifest));
  git('add', 'samples/usage.yaml');
  git('-c','user.name=Fixture','-c','user.email=fixture@example.test','commit','-qm','base');
  const sha = git('rev-parse','HEAD');
  const event = join(cwd, 'event.json');
  await writeFile(event, JSON.stringify({ pull_request:{ base:{sha} } }));
  manifest.clients.shift();
  await writeFile(usage, JSON.stringify(manifest));
  const summary = join(cwd, 'report.md');
  const check = (input = 'replay.json') => spawnSync(process.execPath, [join(root,'dist/breakcheck.mjs')], {
    cwd, encoding:'utf8', env: { PATH:process.env.PATH, INPUT_SPEC:v2, INPUT_BASELINE:v1,
      GITHUB_STEP_SUMMARY:summary, GITHUB_EVENT_PATH:event, GITHUB_EVENT_NAME:'pull_request', INPUT_USAGE:'samples/usage.yaml', INPUT_REPLAY:input,
      'INPUT_FAIL-ON':'affected', RUNNER_TEMP:cwd },
  });
  const result = check();
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /Usage edits proposed/);
  assert.match(result.stdout, /Mobile team/);
  const markdown = await readFile(summary, 'utf8');
  assert.ok(markdown.includes('/blob/' + revision + '/examples/replay-pr.mjs#L'));
  assert.match(markdown, /unverified · advisory only/);
  assert.match(markdown, /Mobile .*pass .*fail .*New failure/);
  assert.match(markdown, /Admin .*pass .*pass .*Both passed/);
  assert.match(markdown, /Web .*Untested/);
  assert.doesNotMatch(check('').stdout, /Consumer replay/);
  // A fabricated pass is advisory even when it names the right test and bytes.
  const forged = structuredClone(evidence);
  Object.assign(forged.results[0], { after:'pass', verdict:'passed' });
  await writeFile(replay, JSON.stringify(forged));
  const blocked = check();
  assert.equal(blocked.status, 1);
  assert.match(blocked.stdout, /Mobile .*Both passed/);
  assert.match(blocked.stdout, /Mobile team/);
  assert.match(markdown, /Admin — unknown/);
  assert.doesNotMatch(markdown, /example@example.test|checkout.*Alex/);
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY,
      '## Simulated consumer PR · expected rejection\n\nThe proposed usage file drops Mobile. The base still protects it.\n\n' + markdown);
  }
  await writeFile(usage, 'invalid');
  assert.equal(check().status, 2);
  await rm(usage);
  assert.equal(check().status, 2);
});
