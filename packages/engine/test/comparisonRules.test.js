import assert from 'node:assert/strict';
import test from 'node:test';
import { compareSpecs } from '@breakcheck/engine';
import { comparisonCases } from './fixtures/comparisonCases.js';

for (const sample of comparisonCases) {
  test(`comparison rule sample - ${sample.name}`, () => {
    const original = JSON.stringify([sample.from, sample.to]);
    const report = compareSpecs(sample.from, sample.to);
    assert.deepEqual(report.changes.map(({ type, severity, field }) => ({ type, severity, field })), sample.expected);
    const count = severity => sample.expected.filter(change => change.severity === severity).length;
    assert.deepEqual(report.summary, {
      total: sample.expected.length,
      breaking: count('breaking'),
      warning: count('warning'),
      safe: count('safe'),
    });
    assert.ok(report.changes.every(change => typeof change.message === 'string' && change.message.length > 0));
    assert.equal(JSON.stringify([sample.from, sample.to]), original);
  });
}
