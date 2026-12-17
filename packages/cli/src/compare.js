import { readFile, stat } from 'node:fs/promises';
import { compareParsedSpecs, parseOpenApi } from '@breakcheck/engine';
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
  const after = parseOpenApi(await readSpec(current, 'Current'));
  const bytes = await loadBaseline(baseline, options);
  const before = bytes === null
    ? await readSpec(baseline, 'Baseline')
    : parseOpenApiInput(bytes.toString('utf8'));
  return compareParsedSpecs(parseOpenApi(before), after);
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
