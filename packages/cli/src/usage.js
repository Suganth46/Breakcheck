import { readFile, lstat, realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import { maxSpecBytes } from '@breakcheck/input';
import { parseUsage } from '@breakcheck/input/usage';
import { loadBaseline } from './baseline.js';

export async function readUsage(file, env = process.env) {
  const pull = ['pull_request', 'pull_request_target'].includes(env.GITHUB_EVENT_NAME);
  if (pull && (!/^[\w./-]+$/.test(file) || file.startsWith('/') || file.split('/').includes('..')
      || await realpath(file) !== resolve(file))) {
    throw new Error('Use a repository-relative usage file without symlinks.');
  }
  const info = await lstat(file);
  if (!info.isFile() || info.size > maxSpecBytes) throw new Error('Expected a regular usage file up to 2 MB.');
  const proposed = parseUsage(await readFile(file, 'utf8'));
  if (!pull) return { clients: proposed };

  const event = JSON.parse(await readFile(env.GITHUB_EVENT_PATH, 'utf8'));
  const sha = event.pull_request?.base?.sha;
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error('Cannot determine the trusted PR base.');
  let base;
  try { base = await loadBaseline('git:' + sha + ':' + file, { relativeToCwd: true }); }
  catch { throw new Error('Fetch the PR base and commit the usage file there before enforcing it.'); }
  const clients = parseUsage(base.toString('utf8'));
  return { clients, base: sha, proposedChanges: JSON.stringify(clients) !== JSON.stringify(proposed) };
}
