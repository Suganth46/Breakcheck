import { readFile, stat } from 'node:fs/promises';
import { compareParsedSpecs, parseOpenApi, responseExample } from '@breakcheck/engine';
import { maxSpecBytes, parseOpenApiInput } from '@breakcheck/input';
import { loadBaseline } from './baseline.js';
import { MissingBaseline } from './download.js';
import { formatCounts } from './github.mjs';

async function readSpec(path, label) {
  try {
    const file = await stat(path);
    if (!file.isFile()) throw new Error('Expected a regular file');
    if (file.size > maxSpecBytes) throw new Error('Payload Too Large');
    return parseOpenApiInput(await readFile(path, 'utf8'));
  } catch (error) {
    if (label === 'Baseline' && error.code === 'ENOENT') {
      throw new MissingBaseline('Baseline: ENOENT, local file not found.');
    }
    throw new Error(`${label}: ${error.message}`, { cause: error });
  }
}

export async function compareFiles(baseline, current, options = {}) {
  // Check the candidate even if the first run has no baseline yet.
  const candidate = await readSpec(current, 'Current');
  const after = parseOpenApi(candidate);
  const bytes = await loadBaseline(baseline, options);
  const before = bytes === null
    ? await readSpec(baseline, 'Baseline')
    : parseOpenApiInput(bytes.toString('utf8'));
  const report = compareParsedSpecs(parseOpenApi(before), after);
  if (options.examples) {
    const losses = report.changes.filter(change => change.type === 'output_optional');
    report.example = losses.length === 1 ? responseExample(before, candidate, losses[0])
      : { reason: 'Expected exactly one lost response guarantee.' };
  }
  return report;
}

export function formatMarkdown({ summary, changes }) {
  const lines = [
    '## BreakCheck', '',
    formatCounts(summary), '',
  ];
  for (const { severity, message } of changes) {
    // Keep user-supplied paths and field names inside a single code span.
    const text = message.replace(/[\r\n]+/g, ' ');
    const runs = text.match(/`+/g) ?? [];
    const longest = runs.reduce((max, run) => Math.max(max, run.length), 0);
    const fence = '`'.repeat(longest + 1);
    lines.push(`- **${severity}** ${fence} ${text} ${fence}`);
  }
  return lines.join('\n').trimEnd();
}
