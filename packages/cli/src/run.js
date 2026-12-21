import { addImpactReport } from '@breakcheck/engine';
import { readReplay } from './replayEvidence.js';
import { readUsage } from './readUsage.js';
import { appendFile, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { annotations, effectivePolicy, failsPolicy, renderSummary } from './github.mjs';
import { MissingBaseline } from '@breakcheck/input/download';
import { compareFiles, formatMarkdown } from './compare.js';

const usage = 'Usage: breakcheck compare <baseline> <current> [--usage FILE] [--replay FILE] [--examples] [--fail-on breaking|warning|affected|review|never] [--format json|markdown|github] [--run-id ID] [--on-missing-baseline fail|notice]';

function parseCommand(args) {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      'fail-on': { type: 'string', default: 'breaking' },
      'run-id': { type: 'string' },
      'on-missing-baseline': { type: 'string', default: 'fail' },
      usage: { type: 'string' },
      replay: { type: 'string' },
      examples: { type: 'boolean' },
      format: { type: 'string', default: 'markdown' },
    },
  });
  const [command, baseline, current] = positionals;
  if (command !== 'compare' || positionals.length !== 3 || !baseline || !current) {
    throw new Error(usage);
  }
  const failOn = values['fail-on'];
  if (!['breaking', 'warning', 'affected', 'review', 'never'].includes(failOn)) throw new Error('fail-on must be breaking, warning, affected, review or never.');
  if (!['json', 'markdown', 'github'].includes(values.format)) throw new Error('format must be json, markdown or github.');
  if (!['notice', 'fail'].includes(values['on-missing-baseline'])) {
    throw new Error('on-missing-baseline must be notice or fail.');
  }
  const runId = values['run-id'];
  if (runId !== undefined && (!baseline.startsWith('artifact:') || !/^[1-9]\d*$/.test(runId))) {
    throw new Error('Use --run-id with a positive run ID and an artifact: baseline.');
  }
  if (values.usage === '') throw new Error('Expected a usage file.');
  if (values.examples && values.format !== 'json') throw new Error('--examples requires --format json.');
  if (values.replay !== undefined && (!values.replay || !values.usage)) throw new Error('--replay requires a file and --usage.');
  return { baseline, current, replayFile: values.replay, examples: values.examples, usageFile: values.usage, format: values.format, failOn, runId, onMissing: values['on-missing-baseline'] };
}

async function writeOutputs(report) {
  if (!process.env.GITHUB_OUTPUT) return;
  // Consecutive action steps must keep separate reports until the job ends.
  const directory = await mkdtemp(join(process.env.RUNNER_TEMP || tmpdir(), 'breakcheck-'));
  const path = join(directory, 'report.json');
  await writeFile(path, JSON.stringify(report));
  const outputs = [`report-path=${path}`];
  if (report.summary) {
    const { breaking, warning = 0, safe } = report.summary;
    outputs.push(`breaking-count=${breaking}`, `warning-count=${warning}`, `safe-count=${safe}`);
  }
  await appendFile(process.env.GITHUB_OUTPUT, outputs.join('\n') + '\n');
}

export async function run(args, connected) {
  if (args.length === 1 && args[0] === '--help') {
    console.log(usage);
    return 0;
  }
  const { baseline, current, format, failOn, runId, onMissing, usageFile, examples, replayFile } = parseCommand(args);
  if (connected && usageFile) throw new Error('Connected checks use the project registry.');
  if (['affected','review'].includes(failOn) && !usageFile && !connected) throw new Error('Impact policies require --usage.');
  const usage = usageFile && await readUsage(usageFile);
  const replay = replayFile && await readReplay(replayFile);
  let report;
  try {
    report = connected ? await connected(current) : await compareFiles(baseline, current, { runId, examples, replay, clients: usage?.clients });
  } catch (error) {
    if (!(error instanceof MissingBaseline) || onMissing === 'fail') throw error;
    const message = `Comparison skipped. ${error.message}`;
    if (format === 'json') console.log(JSON.stringify({ skipped: true, message }));
    else if (format === 'github') {
      await writeOutputs({ skipped: true, message });
      console.log(`::notice::${message}`);
      if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `## BreakCheck\n\n${message}\n`);
    } else console.log(message);
    return 0;
  }
  if (usage) {
    report = addImpactReport(report, usage.clients, Date.now());
    if (usage.base) report.usage = { base: usage.base, proposedChanges: usage.proposedChanges };
  }
  if (failOn === 'affected' && !report.impact) throw new Error('The affected policy needs an impact report.');
  const policy = effectivePolicy(report, failOn);
  const failed = report.changes.some(change => failsPolicy(change, policy));
  if (format === 'json') {
    console.log(JSON.stringify(report));
  } else if (format === 'markdown' && !report.impact) {
    console.log(formatMarkdown(report));
  } else {
    const clients = [...new Map(report.changes.flatMap(c => c.affected_clients ?? []).map(c => [c.id, c])).values()];
    const summary = renderSummary({ result: report }, { failOn, failed, clients }, { full: format === 'markdown' });
    console.log(summary);
    if (format === 'github') {
      await writeOutputs(report);
      const file = process.env.BREAKCHECK_SPEC_PATH || current;
      if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
      const source = await readFile(current, 'utf8');
      for (const command of annotations(report, failOn, file, source)) console.log(command);
    }
  }
  return failed ? 1 : 0;
}
