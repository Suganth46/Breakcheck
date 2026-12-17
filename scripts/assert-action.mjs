import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const steps = JSON.parse(process.env.STEPS);

function checkStatus(name, code) {
  const { outcome, outputs } = steps[name];
  // GitHub changes the conclusion of a continued failure, but preserves outcome.
  assert.equal(outcome, code === 0 ? 'success' : 'failure', `${name} outcome`);
  assert.equal(outputs['exit-code'], String(code), `${name} exit code`);
  return outputs;
}

function readReport(name, outputs) {
  assert.ok(outputs['report-path'], `${name} must provide a report`);
  return JSON.parse(readFileSync(outputs['report-path'], 'utf8'));
}

// Expectations come from the sample contracts, independently of the engine.
function checkComparison(name, code, breaking) {
  const outputs = checkStatus(name, code);
  assert.equal(outputs['breaking-count'], String(breaking), `${name} breaking count`);
  assert.equal(outputs['warning-count'], '0', `${name} warning count`);
  assert.equal(outputs['safe-count'], '1', `${name} safe count`);
  const { summary, changes } = readReport(name, outputs);
  assert.equal(summary.breaking, breaking, `${name} report breaking count`);
  assert.equal(summary.safe, 1, `${name} report safe count`);
  assert.equal(summary.total, breaking + 1, `${name} report total`);
  const details = changes.map(({ type, severity, field }) => [type, severity, field]);
  assert.deepEqual(details, breaking
    ? [['field_removed', 'breaking', 'id'], ['field_added', 'safe', 'userId']]
    : [['endpoint_added', 'safe', null]], `${name} changes`);
  console.log(`${name} passed`);
}

checkComparison('breaking', 1, 1);
checkComparison('safe', 0, 0);
checkComparison('advisory', 0, 1);
checkComparison('git', 1, 1);
checkComparison('artifact', 1, 1);
const missing = checkStatus('missing', 2);
assert.ok(!missing['report-path'], 'Input errors must not produce a comparison');
const skipped = readReport('first_run', checkStatus('first_run', 0));
assert.equal(skipped.skipped, true);
assert.match(skipped.message, /local file not found/i);
console.log('Both missing baseline policies passed');
