import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { replayDocument } from '../src/replayEvidence.js';
import { replay } from '../src/replay.js';

test('replay evidence is tied to the spec bytes and registered consumer test', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'bc-evidence-'));
  t.after(() => rm(cwd, { recursive:true, force:true }));
  const files = ['users-v1.json', 'users-v2.json'].map(file => join(import.meta.dirname, '../../../samples', file));
  const [before, after] = await Promise.all(files.map(file => readFile(file)));
  const operation = { method:'GET', path:'/users/{id}', status:'200', mediaType:'application/json' };
  const revision = 'a'.repeat(40);
  const source = { commit:revision, file:'tests/user.js', test:'read user', line:3 };
  const usage = [{...operation, location:'response', field:'id', source}];
  const clients = [{name:'Mobile', owner:'Team', usage}];
  await writeFile(join(cwd,'usage.json'), JSON.stringify({ version:1, clients }));
  const result = await replay({...operation, client:'Mobile', test:source.test, revision,
    baselineId:'old', candidateId:'new', baseline:{}, candidate:{id:1}}, data => Boolean(data.id));

  async function run(results, patch = {}) {
    const document = {...replayDocument(before, after, results), ...patch};
    await writeFile(join(cwd,'report.json'), JSON.stringify(document));
    return spawnSync(process.execPath, [join(import.meta.dirname,'../bin/breakcheck.js'), 'compare', ...files,
      '--usage','usage.json','--replay','report.json','--fail-on','affected'], {cwd, encoding:'utf8', env:{}});
  }
  const valid = await run([result]);
  assert.equal(valid.status, 1, valid.stderr);
  assert.match(valid.stdout, /fail .*pass .*Inconclusive/);
  assert.match(valid.stdout, /revision unavailable/);
  const mixedCase = { ...result, mediaType: 'Application/JSON' };
  const matched = await run([mixedCase]);
  assert.equal(matched.status, 1);
  assert.match(matched.stdout, /fail .*pass .*Inconclusive/);
  assert.doesNotMatch(matched.stdout, /Untested|unrelated or stale/);
  assert.equal((await run([result, mixedCase])).status, 2);
  for (const key of ['baseline','candidate']) {
    const mismatch = await run([result], {[key]:'0'.repeat(64)});
    assert.equal(mismatch.status, 1);
    assert.match(mismatch.stdout, /Unusable evidence/);
    assert.doesNotMatch(mismatch.stdout, /Inconclusive/);
  }
  const stale = await run(['client','test','path','method','revision','status','mediaType'].map((key,i) =>
    ({...result,[key]:['Web','other','/other','DELETE','c'.repeat(40),'404','text/xml'][i]})));
  assert.match(stale.stdout, /7 unrelated or stale/);
  assert.match(stale.stdout, /Mobile .*Untested/);

  for (const rows of [[result,result], [{...result, test:'[click](https://example.org)'}],
    [{...result, after:'fail', verdict:'passed'}], [{...result, error:'seed-private'}],
    [{...result, test:'seed-private'.repeat(6000)}]]) {
    const invalid = await run(rows);
    assert.equal(invalid.status, 2);
    assert.doesNotMatch(invalid.stdout + invalid.stderr, /seed-private|example\.org/);
  }
});
