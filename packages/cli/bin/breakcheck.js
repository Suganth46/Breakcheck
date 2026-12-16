#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { compareFiles, formatMarkdown } from '../src/compare.js';

const usage = 'Usage: breakcheck compare <baseline> <current> [--fail-on breaking] [--format json|markdown]';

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
  if (!['json', 'markdown'].includes(values.format)) throw new Error('format must be json or markdown.');
  return { baseline, current, format: values.format };
}

async function main(args) {
  if (args.length === 1 && args[0] === '--help') {
    console.log(usage);
    return 0;
  }
  const { baseline, current, format } = parseCommand(args);
  const report = await compareFiles(baseline, current);
  console.log(format === 'json' ? JSON.stringify(report) : formatMarkdown(report));
  return report.summary.breaking > 0 ? 1 : 0;
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  console.error(`BreakCheck: ${error.message.replace(/[\r\n]+/g, ' ')}`);
  process.exitCode = 2;
}
