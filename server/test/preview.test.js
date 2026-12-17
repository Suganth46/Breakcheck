import assert from 'node:assert/strict';
import test from 'node:test';
import { preview } from '../src/services/preview.js';
import { users, versions } from '../../client/src/demoSpecs.js';

const fixture = { from:users('id'), to:users('userId'), usage: versions };
const rollout = { transition:users('id','userId'), oldField:'id', newField:'userId' };

test('preview requires a real transition and a confirmed rename', () => {
  assert.throws(() => preview({...fixture, rollout:{ ...rollout, newField:'name' }}, Date.now()), /Select one/);
  assert.throws(() => preview({...fixture, rollout:{ ...rollout, transition:fixture.to }}, Date.now()), /Select one/);
  const { result, rollout: plan } = preview({...fixture, rollout:{...rollout, retired:[1]}}, Date.now());
  assert.equal(result.impact.affected_clients, 1);
  assert.equal(plan.introduce.summary.breaking, 0);
  assert.equal(plan.remove.summary.breaking, 1);
  assert.equal(plan.remove.impact.affected_clients, 0);
  assert.deepEqual(plan.remove.coverage.map(row => row.name), ['Mobile 2', 'Admin']);
});
