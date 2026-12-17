import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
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
