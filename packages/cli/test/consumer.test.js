import { fileURLToPath } from 'node:url';
import readId from './fixtures/read-id.cjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseUsage } from '@breakcheck/input/usage';
import { addImpactReport } from '@breakcheck/engine';
import { consumerTest } from '../src/consumer.js';
import { renderSummary } from '../src/github.mjs';

const settings = { name:'Mobile', owner:'Team', method:'GET', path:'/users/:id', test:'checkout',
  root: fileURLToPath(new URL('../../../', import.meta.url)) };
const commit = 'a'.repeat(40);

for (const pinned of [true, false]) {
  test('record only explicit reads and render ' + (pinned ? 'a pinned link' : 'a local fallback'), () => {
    const recorder = consumerTest({ ...settings, ...(pinned && { repository:'example/mobile', commit }) });
    const payload = { email:'hidden@example.test', id:'secret-value', nested:[{sku:'private'}] };
    assert.equal(recorder.read(payload, 'id'), 'secret-value');
    recorder.read(payload,'nested',0,'sku');
    const { manifest, added, unobserved } = recorder.review(['id','name']);
    assert.deepEqual(added,['nested[].sku']);
    assert.deepEqual(unobserved,['name']);
    const raw = JSON.stringify(manifest);
    assert.equal(JSON.stringify(recorder.review().manifest),raw);
    assert.doesNotMatch(raw,/secret-value|hidden|private|email|https?:|\/workspace\//);
    const clients = parseUsage(raw);
    const change = { method:'GET', path:'/users/{id}', location:'response', field:'id', severity:'breaking', message:'lost id' };
    const result = addImpactReport({ changes:[change], summary:{ breaking:1, safe:0 } },clients);
    const summary = renderSummary({ result }, { failOn:'breaking', failed:true, clients });
    assert.match(summary,/Test coverage/);
    if (pinned) assert.ok(summary.includes('/blob/' + commit + '/packages/cli/test/consumer.test.js#L'));
    else assert.match(summary,/revision unavailable/);
  });
}

test('reject raw URLs and machine paths', () => {
  const recorder = consumerTest({ ...settings, path:'https://example.org/users/42?token=secret' });
  recorder.read({id:1},'id');
  assert.throws(() => recorder.review(), /path template/);
  const file = {test:'checkout',file:'/absolute/file.js',line:42};
  const usage = [{method:'GET',path:'/users',location:'response',field:'id',source:file}];
  assert.throws(() => parseUsage(JSON.stringify({version:1,clients:[{name:'X',owner:'Y',usage}]})), /relative test/);
});

test('CommonJS callers record repository-relative paths', () => {
  const recorder = consumerTest(settings);
  assert.equal(readId(recorder), 42);
  const [entry] = recorder.review().manifest.clients[0].usage;
  assert.equal(entry.source.file, 'packages/cli/test/fixtures/read-id.cjs');
});

test('zero reads leave every declaration unobserved without allowing empty enforcement', () => {
  const { manifest, added, unobserved } = consumerTest(settings).review(['id', 'name']);
  assert.deepEqual(added, []);
  assert.deepEqual(unobserved, ['id', 'name']);
  assert.throws(() => parseUsage(JSON.stringify(manifest)), /at least one usage/);
});
