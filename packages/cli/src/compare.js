import { readFile, stat } from 'node:fs/promises';
import { compareSpecs } from '@breakcheck/engine';
import { maxSpecBytes, parseOpenApiInput } from '@breakcheck/input';

async function readSpec(path, label) {
  try {
    const file = await stat(path);
    if (!file.isFile()) throw new Error('Expected a regular file');
    if (file.size > maxSpecBytes) throw new Error('Payload Too Large');
    return parseOpenApiInput(await readFile(path, 'utf8'));
  } catch (error) {
    throw new Error(`${label}: ${error.message}`, { cause: error });
  }
}

export async function compareFiles(baseline, current) {
  const before = await readSpec(baseline, 'Baseline');
  const after = await readSpec(current, 'Current');
  return compareSpecs(before, after);
}

export function formatMarkdown({ summary, changes }) {
  const lines = [
    '## BreakCheck', '',
    `${summary.breaking} breaking, ${summary.safe} safe`, '',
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
