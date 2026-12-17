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
function checkComparison(name, code, expected) {
  const outputs = checkStatus(name, code);
  const { summary, changes } = readReport(name, outputs);
  for (const severity of ['breaking', 'warning', 'safe']) {
    const count = expected.filter(change => change[1] === severity).length;
    assert.equal(outputs[`${severity}-count`], String(count), `${name} ${severity} count`);
    assert.equal(summary[severity], count, `${name} report ${severity} count`);
  }
  assert.equal(summary.total, expected.length, `${name} report total`);
  const details = changes.map(({ type, severity, field }) => [type, severity, field]);
  assert.deepEqual(details, expected, `${name} changes`);
  console.log(`${name} passed`);
}

const rename = [['field_removed', 'breaking', 'id'], ['field_added', 'safe', 'userId']];
const warning = [['response_added', 'warning', '$']];
checkComparison('breaking', 1, rename);
checkComparison('safe', 0, [['endpoint_added', 'safe', null]]);
checkComparison('warning_default', 0, warning);
checkComparison('warning_strict', 1, warning);
checkComparison('advisory', 0, rename);
checkComparison('git', 1, rename);
checkComparison('artifact', 1, rename);
const missing = checkStatus('missing', 2);
assert.ok(!missing['report-path'], 'Input errors must not produce a comparison');
const skipped = readReport('first_run', checkStatus('first_run', 0));
assert.equal(skipped.skipped, true);
assert.match(skipped.message, /local file not found/i);
console.log('Both missing baseline policies passed');
