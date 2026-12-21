import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {rules} from '../../client/src/rules.js';

test('each emitted rule has a before, after, severity and reason', async () => {
  const types = new Set(['schema_added','schema_removed','field_added','field_removed']);
  for (const file of ['compareSpecs','constraints','security','enumValues']) {
    const source = await readFile(new URL('../../packages/engine/src/'+file+'.js',import.meta.url),'utf8');
    for (const [,name] of source.matchAll(/'([a-z]+(?:_[a-z]+)+|deprecated)'/g)) types.add(name);
  }
  assert.deepEqual(new Set(Object.keys(rules)),types);
  for (const row of Object.values(rules)) {
    assert.equal(row.length,4);
    assert.ok(row.every(Boolean));
    assert.match(row[2], /^(Breaking|Safe|Warning)$/);
  }
});
