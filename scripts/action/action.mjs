import * as core from '@actions/core';
import { appendFile, readFile, stat } from 'node:fs/promises';
import { run } from '../../packages/cli/src/run.js';

async function connected(file) {
  const url = new URL(core.getInput('api-url'));
  if (url.protocol !== 'https:' || url.username || url.password || url.href !== url.origin + '/') {
    throw new Error('Expected an HTTPS API origin.');
  }
  if ((await stat(file)).size > 2097152) throw new Error('Spec exceeds 2 MB.');
  const content = await readFile(file, 'utf8');
  const baseline = core.getInput('baseline');
  const response = await fetch(new URL('/api/ci/check', url), {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(90000),
    headers: {Authorization: 'Bearer ' + core.getInput('api-key'), 'Content-Type':'application/json'},
    body: JSON.stringify({content, from: baseline ? Number(baseline) : undefined}),
  });
  if (!response.ok) throw new Error('API check failed with HTTP ' + response.status);
  return (await response.json()).result;
}

async function main() {
  const token = core.getInput('github-token');
  const key = core.getInput('api-key');
  for (const secret of [token,key]) if (secret) core.setSecret(secret);
  process.env.GITHUB_TOKEN = token;
  const url = core.getInput('api-url');
  if (!!key !== !!url) throw new Error('Set api-url and api-key together.');
  const baseline = core.getInput('baseline');
  if (url && baseline && !/^[1-9]\d*$/.test(baseline)) throw new Error('Expected a saved baseline ID.');
  const args = ['compare','--format','github','--fail-on',core.getInput('fail-on') || 'breaking',
    '--on-missing-baseline',core.getInput('on-missing-baseline') || 'fail'];
  const usage = core.getInput('usage');
  if (usage) args.push('--usage', usage);
  const replay = core.getInput('replay');
  if (replay) args.push('--replay', replay);
  const runId = core.getInput('run-id');
  if (runId) args.push('--run-id',runId);
  return run([...args,'--',baseline || (url ? 'pinned' : ''),core.getInput('spec')], url && connected);
}

try {
  process.exitCode = await main();
} catch (error) {
  core.error(error.message);
  process.exitCode = 2;
}
if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, 'exit-code=' + process.exitCode + '\n');
