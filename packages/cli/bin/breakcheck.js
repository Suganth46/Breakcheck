#!/usr/bin/env node
import { appendFile, readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { annotations, renderSummary } from '../src/github.mjs';
import { compareFiles, formatMarkdown } from '../src/compare.js';

const usage = 'Usage: breakcheck compare <baseline> <current> [--fail-on breaking] [--format json|markdown|github]';

function parseCommand(args) {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      'fail-on': { type: 'string', default: 'breaking' },
      format: { type: 'string', default: 'markdown' },
    },
  });
  const [command, baseline, current] = positionals;
  if (command !== 'compare' || positionals.length !== 3 || !baseline || !current) {
    throw new Error(usage);
  }
  if (values['fail-on'] !== 'breaking') throw new Error('fail-on must be breaking.');
  if (!['json', 'markdown', 'github'].includes(values.format)) throw new Error('format must be json, markdown or github.');
  return { baseline, current, format: values.format };
}

async function main(args) {
  if (args.length === 1 && args[0] === '--help') {
    console.log(usage);
    return 0;
  }
  const { baseline, current, format } = parseCommand(args);
  const report = await compareFiles(baseline, current);
  const failed = report.summary.breaking > 0;
  if (format === 'github') {
    const summary = renderSummary({ result: report }, { failOn: 'breaking', failed, clients: [] });
    const file = process.env.BREAKCHECK_SPEC_PATH || current;
    console.log(summary);
    if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
    const source = await readFile(current, 'utf8');
    for (const command of annotations(report, 'breaking', file, source)) console.log(command);
  } else {
    console.log(format === 'json' ? JSON.stringify(report) : formatMarkdown(report));
  }
  return failed ? 1 : 0;
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  console.error(`BreakCheck: ${error.message.replace(/[\r\n]+/g, ' ')}`);
  process.exitCode = 2;
}
