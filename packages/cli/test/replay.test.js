import assert from 'node:assert/strict';
import test from 'node:test';
import { replay } from '../src/replay.js';
import { original, replacement, mobile, admin, fallback } from '../../../client/src/userAssertions.js';

const pair = {
  method: 'GET', path: '/users/{id}', status: '200', mediaType: 'application/json',
  baselineId: 'original', candidateId: 'replacement', baseline: original, candidate: replacement,
  client: 'Mobile', test: 'checkout',
};

test('the same assertions distinguish a broken reader from a working fallback', async () => {
  const result = await replay(pair, mobile);
  assert.deepEqual([result.before, result.after, result.verdict], ['pass', 'fail', 'regression']);
  for (const assertion of [admin, fallback]) assert.equal((await replay(pair, assertion)).verdict, 'passed');
});

test('failed baselines and missing fixtures never establish a regression or pass', async () => {
  for (const input of [{baseline: {}}, {baseline: undefined}, {candidate: undefined}]) {
    assert.equal((await replay({...pair, ...input}, mobile)).verdict, 'inconclusive');
  }
  assert.equal((await replay(pair, () => { throw new Error(); })).verdict, 'inconclusive');
});

test('each run has isolated data and exported metadata excludes secrets and errors', async () => {
  const fixture = {user: {id:'seed-token'}};
  const result = await replay({...pair, baseline: fixture, candidate: fixture, token:'hidden'}, async data => {
    assert.equal(data.user.id, 'seed-token');
    delete data.user.id;
  });
  assert.equal(result.verdict, 'passed');
  assert.equal(fixture.user.id, 'seed-token');
  const rejected = await replay(pair, async data => {
    if (!data.id) throw new Error('hidden /private/path');
  });
  assert.equal(rejected.verdict, 'regression');
  assert.doesNotMatch(JSON.stringify([result, rejected]), /hidden|seed-token|private|Alex|42/);
  await assert.rejects(replay({...pair, test:'/home/private.js'}, mobile), /static replay/);
});

test('optional example export preserves the CLI decision and ordinary JSON', async t => {
  const { mkdtemp, readFile, writeFile, rm } = await import('node:fs/promises');
  const { execFileSync, spawnSync } = await import('node:child_process');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const cwd = await mkdtemp(join(tmpdir(), 'bc-example-'));
  t.after(() => rm(cwd, { recursive:true, force:true }));
  const source = new URL('../../../samples/users-v1.json', import.meta.url);
  const spec = JSON.parse(await readFile(source));
  await writeFile(join(cwd, 'before.json'), JSON.stringify(spec));
  spec.components.schemas.User.required = ['name'];
  await writeFile(join(cwd, 'after.json'), JSON.stringify(spec));
  const compare = (...args) => spawnSync(process.execPath, [join(import.meta.dirname, '../bin/breakcheck.js'),
    'compare','before.json','after.json','--format','json',...args], {cwd, encoding:'utf8'});
  const full = compare('--examples');
  assert.equal(full.status, 1, full.stderr);
  const { example, ...rest } = JSON.parse(full.stdout);
  assert.deepEqual(rest, JSON.parse(compare().stdout));
  assert.deepEqual(example.candidate, {name:'sample'});
  await writeFile(join(cwd,'report.json'), full.stdout);
  assert.match(execFileSync(process.execPath, [join(import.meta.dirname, '../../../examples/replay-example.mjs'),
    'report.json'], {cwd, encoding:'utf8'}), /regression/);
});
