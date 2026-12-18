import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseUsage } from '@breakcheck/input/usage';

const path = relative => fileURLToPath(new URL(relative, import.meta.url));
const fixture = path('../../../samples/usage.yaml');
const run = (...args) => spawnSync(process.execPath, [
  path('../bin/breakcheck.js'), 'compare', path('../../../samples/users-v1.json'),
  path('../../../samples/users-v2.json'), ...args,
], { encoding: 'utf8', env: { PATH: process.env.PATH } });

test('offline JSON and Markdown name only matched consumers', () => {
  const args = ['--usage', fixture, '--fail-on', 'affected'];
  const result = run(...args, '--format', 'json');
  assert.equal(result.status, 1);
  assert.deepEqual(JSON.parse(result.stdout).changes[0].affected_clients.map(app => app.name), ['Mobile']);
  const markdown = run(...args, '--format', 'markdown');
  assert.match(markdown.stdout, /Mobile team/);
  assert.doesNotMatch(markdown.stdout.split("### Affected apps").at(-1), /Admin/);
  assert.match(markdown.stdout, /Admin — unknown/);
  assert.equal(run('--usage', fixture + '.missing', '--on-missing-baseline','notice').status, 2);
  assert.equal(run('--usage', fixture, '--fail-on', 'never').status, 0);
});

test('usage must have unambiguous client names and valid path templates', () => {
  const entry = {method:'GET', path:'/users/{id}', location:'response', field:'id'};
  const app = {name:'Mobile', owner:'Team', usage:[entry]};
  const read = (...clients) => parseUsage(JSON.stringify({version:1, clients}));
  assert.throws(() => read(), /at least one/);
  assert.throws(() => read(app, {...app, name:'mobile '}), /duplicate client/);
  assert.throws(() => read({...app, usage:[entry,entry]}), /duplicate field/);
  for (const path of ['invalid','//host','/users?id=1','/users/{id']) {
    assert.throws(() => read({...app, usage:[{...entry,path}]}), /path template/);
  }
  assert.throws(() => read({...app, foo:true}), /expects only/);
});

test('usage reviews accept a revision and require a UTC timestamp', () => {
  const app = { name:'Admin', owner:'Team', usage:[{ method:'GET', path:'/users', location:'response', field:'id' }] };
  const parse = () => parseUsage(JSON.stringify({version:1, clients:[app]}))[0];
  assert.equal(parse().review, undefined);
  app.review = { revision:'2.1', verified_at:'invalid' };
  assert.throws(parse, /UTC/);
  app.review.verified_at = '2026-01-30T00:00:00Z';
  assert.deepEqual(parse().review, app.review);
});

test('PR enforcement uses the same nested file even if the root has a namesake', async t => {
  const root = await mkdtemp(join(tmpdir(), 'breakcheck-usage-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, 'app');
  await mkdir(cwd);
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  const usage = await readFile(fixture, 'utf8');
  const edited = usage.replace('field: id', 'field: email');
  await writeFile(join(root, 'usage.yaml'), edited);
  await writeFile(join(cwd, 'usage.yaml'), usage);
  git('init', '-q');
  git('add', '.');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-qm', 'Baseline');
  const sha = git('rev-parse', 'HEAD').trim();
  await writeFile(join(cwd, 'event.json'), JSON.stringify({ pull_request: { base: { sha } } }));
  await writeFile(join(cwd, 'usage.yaml'), edited);
  const result = spawnSync(process.execPath, [path('../bin/breakcheck.js'), 'compare',
    path('../../../samples/users-v1.json'), path('../../../samples/users-v2.json'),
    '--usage', 'usage.yaml', '--fail-on', 'affected', '--format', 'json'],
    { cwd, encoding: 'utf8', env: { PATH: process.env.PATH, GITHUB_EVENT_NAME: 'pull_request', GITHUB_EVENT_PATH: 'event.json' } });
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).usage, { base: sha, proposedChanges: true });
});

test('impact Markdown lists all changes while GitHub limits its summary', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'breakcheck-markdown-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const before = JSON.parse(await readFile(path('../../../samples/users-v1.json'), 'utf8'));
  for (let i = 0; i < 21; i++) before.components.schemas.User.properties['extra' + i] = { type: 'string' };
  const file = join(dir, 'before.json');
  await writeFile(file, JSON.stringify(before));
  const compare = (...args) => spawnSync(process.execPath, [path('../bin/breakcheck.js'), 'compare',
    file, path('../../../samples/users-v2.json'), '--usage', fixture, ...args], { encoding: 'utf8', env: {} }).stdout;
  const changes = JSON.parse(compare('--format', 'json')).changes;
  assert.equal(changes.length, 23);
  const markdown = compare();
  assert.equal(markdown.match(/^\| (breaking|safe) \|/gm).length, changes.length);
  assert.match(markdown, /Mobile team/);
  assert.doesNotMatch(markdown, /omitted/);
  assert.match(compare('--format', 'github'), /Change rows omitted: 3/);
});

test('scope only response body declarations and normalize concrete media types', () => {
  const row = { method:'GET', path:'/users', location:'response', field:'id', status:'404', mediaType:'APPLICATION/JSON' };
  const parse = (...usage) => parseUsage(JSON.stringify({ version:1, clients:[{ name:'App',owner:'Team',usage }] }));
  assert.equal(parse(row, {...row,status:'200'})[0].field_usage[0].mediaType, 'application/json');
  assert.throws(() => parse(row, {...row,mediaType:'application/json'}), /duplicate/);
  for (const other of [{location:'request'}, {field:'header:x'}, {status:200}, {status:'ok'}, {mediaType:'*/*'}]) {
    assert.throws(() => parse({...row,...other}), /response/);
  }
  assert.match(run('--usage',fixture).stdout, /200 application/);
});
