import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { compareSpecs } from '../src/services/compareSpecs.js';
import { comparisonCases, expectedOasdiffChecks } from '../test/fixtures/comparisonCases.js';

const executable = process.env.OASDIFF_BIN || 'oasdiff';
function run(args) {
  const result = spawnSync(executable, args, { encoding: 'utf8', timeout: 30000 });
  if (result.error) throw new Error('Could not run oasdiff. Install it or set OASDIFF_BIN to its executable path.', { cause: result.error });
  if (result.status !== 0) throw new Error(result.stderr || `oasdiff exited with ${result.status}`);
  return result.stdout.trim();
}

console.log(run(['--version']));
const directory = mkdtempSync(join(tmpdir(), 'breakcheck-oasdiff-'));
try {
  for (const sample of comparisonCases) {
    const fromPath = join(directory, 'from.json');
    const toPath = join(directory, 'to.json');
    writeFileSync(fromPath, JSON.stringify(sample.from, null, 2));
    writeFileSync(toPath, JSON.stringify(sample.to, null, 2));
    const actual = JSON.parse(run(['breaking', fromPath, toPath, '--format', 'json']));
    assert.ok(Array.isArray(actual), 'Expected oasdiff JSON changes');
    const expectedBreaking = sample.expected.some(change => change.severity === 'breaking');
    const report = compareSpecs(sample.from, sample.to);
    assert.equal(report.summary.breaking > 0, expectedBreaking, sample.name);
    assert.equal(actual.length > 0, sample.oasdiffBreaking ?? expectedBreaking, sample.name);
    assert.deepEqual(actual.map(change => change.id).sort(), expectedOasdiffChecks.get(sample.name) ?? [], sample.name);
    console.log(`PASS ${sample.name} - ${actual.map(change => change.id).join(', ') || 'safe'}`);
    if (sample.difference) console.log(`  ${sample.difference}`);
  }
  console.log(`Verified ${comparisonCases.length} samples against oasdiff.`);
} finally {
  rmSync(directory, { recursive: true, force: true });
}
