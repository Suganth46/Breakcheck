import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { compareFiles } from '@breakcheck/cli';
import { download, MissingBaseline } from '@breakcheck/input/download';

const cli = fileURLToPath(new URL('../bin/breakcheck.js', import.meta.url));
const current = fileURLToPath(new URL('../../../samples/users-v2.json', import.meta.url));
const previous = await readFile(new URL('../../../samples/users-v1.json', import.meta.url));
const renamed = { total: 2, breaking: 1, warning: 0, safe: 1 };
const token = 'test-token';
const repository = 'owner/repo';
const publicDns = async () => [{ address: '93.184.216.34', family: 4 }];
// A deflated spec/openapi.yml containing "openapi: 3.0.3" and "paths: {}".
const archive = Buffer.from(
  'UEsDBBQAAAAIAAAAIQCRBH9sGwAAABkAAAAQAAAAc3BlYy9vcGVuYXBpLnltbMsvSM1LLMi0UjDWM9Az5ipILMkotlKoruUCAFBLAQIUAxQAAAAIAAAAIQCRBH9sGwAAABkAAAAQAAAAAAAAAAAAAACAAQAAAABzcGVjL29wZW5hcGkueW1sUEsFBgAAAAABAAEAPgAAAEkAAAAAAA==',
  'base64',
);

function response(data, statusCode = 200, headers = {}) {
  const body = Buffer.isBuffer(data) ? data : Buffer.from(JSON.stringify(data));
  return Object.assign(Readable.from([body]), { statusCode, headers });
}

function withNetwork(send) {
  return { repository, token, request: (url, options) => download(url, { ...options, resolve: publicDns, send }) };
}

function run(cwd, ...args) {
  return spawnSync(process.execPath, [cli, 'compare', ...args], { cwd, encoding: 'utf8' });
}

test('git uses the committed blob, including spaces, and gives a checkout hint for missing refs', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'breakcheck-git-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd });
  git('init', '-q');
  await writeFile(join(cwd, 'old spec.json'), previous);
  const subdir = join(cwd, 'sub');
  await mkdir(subdir);
  await writeFile(join(subdir, 'old spec.json'), await readFile(current));
  git('add', '.');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-qm', 'Baseline');
  await writeFile(join(cwd, 'old spec.json'), 'not a spec');
  const result = run(cwd, 'git:HEAD:old spec.json', current, '--format', 'json');
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).summary, renamed);
  const nested = run(subdir, 'git:HEAD:./old spec.json', current, '--format', 'json');
  assert.equal(nested.status, 1, nested.stderr);
  assert.deepEqual(JSON.parse(nested.stdout).summary, renamed);
  const missing = run(cwd, 'git:no-such-ref:api.json', current, '--on-missing-baseline', 'notice');
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /fetch-depth: 0/);
  assert.doesNotMatch(missing.stderr, /\n +at /);
  const absent = run(cwd, 'git:HEAD:missing.json', current, '--on-missing-baseline', 'notice');
  assert.equal(absent.status, 0);
  assert.match(absent.stdout, /Comparison skipped/);
});

test('first-run notice is explicit and never hides a bad candidate or invalid options', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'breakcheck-first-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const env = { GITHUB_STEP_SUMMARY: join(cwd, 'summary.md') };
  const result = spawnSync(process.execPath, [cli, 'compare', 'absent.json', current,
    '--on-missing-baseline', 'notice', '--format', 'github'], { cwd, env, encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /^::notice::Comparison skipped/);
  assert.match(await readFile(env.GITHUB_STEP_SUMMARY, 'utf8'), /Comparison skipped/);
  assert.equal(run(cwd, 'missing.json', current, '--on-missing-baseline', 'fail').status, 2);
  assert.equal(run(cwd, 'missing.json', 'bad.yml', '--on-missing-baseline', 'notice').status, 2);
  assert.equal(run(cwd, 'missing.json', current, '--on-missing-baseline', 'ignore').status, 2);
  assert.equal(run(cwd, 'https://example.org/spec', current, '--on-missing-baseline', 'notice').status, 2);
  assert.equal(run(cwd, 'artifact:spec', current, '--run-id', 'NaN').status, 2);
});

test('a circular path reference fails before a missing baseline can skip the comparison', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'breakcheck-circular-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const file = join(cwd, 'circular.json');
  await writeFile(file, JSON.stringify({ openapi: '3.0.3', paths: { '/users': { $ref: '#/paths/~1users' } } }));
  const result = run(cwd, 'missing.json', file, '--on-missing-baseline', 'notice');
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Circular reference in Path item/);
  assert.equal(result.stdout, '');
  await assert.rejects(compareFiles('url:https://example.org/spec', file, {
    request: () => assert.fail('The invalid candidate should prevent a download'),
  }), /Circular reference in Path item/);
});

test('artifact selects the newest successful default-branch upload, then downloads and unzips it', async () => {
  const calls = [];
  const artifact = (id, head_branch = 'trunk') => ({
    id, name: 'api spec', expired: false, workflow_run: { id: id + 100, head_branch, head_repository_id: 7 },
  });
  const options = withNetwork((url, { headers }) => {
    calls.push(url.pathname);
    if (url.hostname === 'storage.example') {
      assert.equal(headers.Authorization, undefined);
      return response(archive);
    }
    assert.equal(headers.Authorization, 'Bearer ' + token);
    switch (url.pathname) {
      case '/repos/owner/repo': return response({ id: 7, default_branch: 'trunk' });
      case '/repos/owner/repo/actions/artifacts':
        assert.equal(url.searchParams.get('name'), 'api spec');
        return response({ artifacts: [artifact(4, 'feature'), artifact(3), artifact(2), artifact(1)] });
      case '/repos/owner/repo/actions/runs/103': return response({ event: 'push', conclusion: 'failure' });
      case '/repos/owner/repo/actions/runs/102': return response({ event: 'push', conclusion: 'success' });
      case '/repos/owner/repo/actions/artifacts/2/zip':
        if (headers.Accept !== 'application/vnd.github+json') return response({}, 415);
        return response({}, 302, { location: 'https://storage.example/download' });
      default: assert.fail('unexpected API request');
    }
  });
  const report = await compareFiles('artifact:api spec', current, options);
  assert.deepEqual(report.summary, { total: 1, breaking: 0, warning: 0, safe: 1 });
  assert.equal(calls.length, 6);
});

test('explicit run ID, expired or missing artifacts, invalid archives and missing credentials', async () => {
  let artifacts = [];
  let zip = archive;
  const options = withNetwork((url, { headers }) => {
    assert.equal(headers.Accept, 'application/vnd.github+json');
    if (url.pathname === '/repos/owner/repo/actions/artifacts/8/zip') return response(zip);
    assert.equal(url.pathname, '/repos/owner/repo/actions/runs/42/artifacts');
    return response({ artifacts });
  });
  options.runId = '42';
  const compare = () => compareFiles('artifact:spec', current, options);
  await assert.rejects(compare, error => error instanceof MissingBaseline && /artifact not found/.test(error.message));
  artifacts = [{ name: 'spec', id: 8, expired: true }];
  await assert.rejects(compare, error => error instanceof MissingBaseline && /expired/.test(error.message));
  artifacts[0].expired = false;
  assert.deepEqual((await compare()).summary, { total: 1, breaking: 0, warning: 0, safe: 1 });
  zip = Buffer.from('invalid');
  await assert.rejects(compare, /ZIP with one/);
  options.token = '';
  await assert.rejects(compare, /actions: read/);
});

test('release downloads the named binary asset from the latest release', async () => {
  const options = withNetwork((url, { headers }) => {
    if (url.pathname.endsWith('/releases/latest')) {
      assert.equal(headers.Accept, 'application/vnd.github+json');
      return response({ assets: [{ id: 1, name: 'other' }, { id: 2, name: 'openapi.json' }] });
    }
    assert.equal(url.pathname, '/repos/owner/repo/releases/assets/2');
    assert.equal(headers.Accept, 'application/octet-stream');
    return response(previous);
  });
  assert.deepEqual((await compareFiles('release:openapi.json', current, options)).summary, renamed);
  await assert.rejects(compareFiles('release:missing.yml', current, options), MissingBaseline);
  const denied = withNetwork(() => response({}, 403));
  await assert.rejects(compareFiles('release:openapi.json', current, denied), /HTTP 403/);
});

test('URL compares a public spec, pins the validated IP and never receives the GitHub token', async () => {
  const options = withNetwork((url, { lookup, headers, agent }) => {
    assert.equal(headers.Authorization, undefined);
    assert.equal(agent, false);
    lookup(url.hostname, {}, (error, address) => {
      assert.equal(error, null);
      assert.equal(address, '93.184.216.34');
    });
    return response(previous);
  });
  assert.deepEqual((await compareFiles('url:https://spec.example/api.json', current, options)).summary, renamed);
});

test('rejects unsafe protocols, userinfo, special IP ranges, mixed DNS and internal redirects', async () => {
  let requests = 0;
  const send = () => {
    requests++;
    return response({}, 302, { location: 'https://private.example/spec' });
  };
  for (const address of ['127.0.0.1', '0x7f000001', '10.1.2.3', '172.20.1.1', '192.168.0.1',
    '169.254.169.254', '100.64.1.1', '0.0.0.0', '[::1]', '[fd00::1]', '[fe80::1]', '[::ffff:127.0.0.1]']) {
    await assert.rejects(download('https://' + address, { send }), /public addresses/);
  }
  for (const url of ['http://public.example', 'file:///spec', 'https://name:pass@public.example']) {
    await assert.rejects(download(url, { send }), /HTTPS URL/);
  }
  const resolve = async host => host === 'private.example'
    ? [...await publicDns(), { address: '10.0.0.1', family: 4 }] : publicDns();
  await assert.rejects(download('https://public.example', { resolve, send }), /public addresses/);
  assert.equal(requests, 1);
});

test('bounds redirects, DNS time and both declared and streamed bytes', async () => {
  const get = (send, extra) => download('https://public.example', { resolve: publicDns, send, ...extra });
  await assert.rejects(get(() => response({}, 301, { location: '/loop' })), /three redirects/);
  await assert.rejects(get(() => response({}, 200, { 'content-length': '2097153' })), /size limit/);
  await assert.rejects(get(() => response(Buffer.alloc(2097153))), /size limit/);
  const controller = new AbortController();
  const waiting = get(() => assert.fail(), {
    resolve: () => new Promise(() => {}), signal: controller.signal,
  });
  controller.abort();
  await assert.rejects(waiting, /timed out/);
});

test('missing resources are distinct from inaccessible repositories, invalid run IDs and server errors', async () => {
  const absent = withNetwork(url => url.pathname === '/repos/owner/repo'
    ? response({ id: 7 }) : response({}, 404));
  await assert.rejects(compareFiles('release:api.json', current, absent), MissingBaseline);
  await assert.rejects(compareFiles('url:https://example.org/api.json', current, absent), MissingBaseline);
  await assert.rejects(compareFiles('artifact:spec', current, { ...absent, runId: '42' }), /Check run-id/);
  const inaccessible = withNetwork(() => response({}, 404));
  await assert.rejects(compareFiles('release:api.json', current, inaccessible), /HTTP 404/);
  const failed = withNetwork(() => response({}, 500));
  await assert.rejects(compareFiles('url:https://example.org/spec', current, failed), /HTTP 500/);
});

test('waits for a newly uploaded artifact in this run to become visible', async t => {
  const oldId = process.env.GITHUB_RUN_ID;
  process.env.GITHUB_RUN_ID = '101';
  t.after(() => {
    if (oldId === undefined) delete process.env.GITHUB_RUN_ID;
    else process.env.GITHUB_RUN_ID = oldId;
  });
  let attempts = 0;
  const options = withNetwork(url => {
    if (url.pathname.endsWith('/zip')) return response(archive);
    return response({ artifacts: ++attempts === 1 ? [] : [{ name: 'spec', id: 8 }] });
  });
  await compareFiles('artifact:spec', current, { ...options, runId: '101' });
  assert.equal(attempts, 2);
});

test('retries delayed ZIPs in this run only, with a bounded deadline', async t => {
  const oldId = process.env.GITHUB_RUN_ID;
  process.env.GITHUB_RUN_ID = '102';
  t.after(() => {
    if (oldId === undefined) delete process.env.GITHUB_RUN_ID;
    else process.env.GITHUB_RUN_ID = oldId;
  });
  let requests = 0;
  let status = 404;
  const options = withNetwork(url => {
    if (!url.pathname.endsWith('/zip')) return response({ artifacts: [{ name: 'spec', id: 8 }] });
    return ++requests === 2 ? response(archive) : response({}, status);
  });
  const compare = (runId = '102', extra = {}) => compareFiles('artifact:spec', current, {
    ...options, runId, sleep: async () => {}, ...extra,
  });
  await compare();
  assert.equal(requests, 2);
  await assert.rejects(compare(), MissingBaseline);
  assert.equal(requests, 7);
  await assert.rejects(compare('99'), MissingBaseline);
  assert.equal(requests, 8);
  const controller = new AbortController();
  await assert.rejects(compare('102', { signal: controller.signal, sleep: () => controller.abort() }), { name: 'AbortError' });
  assert.equal(requests, 9);
  status = 403;
  await assert.rejects(compare(), /403/);
  assert.equal(requests, 10);
});
