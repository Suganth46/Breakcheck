import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { maxSpecBytes } from '@breakcheck/input';
import { download, MissingBaseline } from '@breakcheck/input/download';
import { githubBaseline } from './githubBaseline.js';

const run = promisify(execFile);

async function gitSpec(source, { cwd, relativeToCwd }) {
  const parts = /^git:([^:]+):(.+)$/.exec(source);
  if (!parts || parts[1].startsWith('-') || parts[2].startsWith('/') || parts[2].split('/').includes('..')) {
    throw new Error('Use git:<ref>:<repository-relative path>.');
  }
  const [, ref, path] = parts;
  const git = async (...args) => {
    const { stdout } = await run('git', args, {
      cwd, encoding: 'buffer', maxBuffer: maxSpecBytes, timeout: 10000,
      env: { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0' },
    });
    return stdout;
  };
  let revision;
  for (const candidate of [ref, `refs/remotes/origin/${ref}`]) {
    try {
      const sha = await git('rev-parse', '--verify', '--end-of-options', `${candidate}^{commit}`);
      revision = sha.toString().trim();
      break;
    } catch (error) {
      if (error.code === 'ENOENT') throw new Error('Install Git to read a git: baseline.');
      if (error.code !== 128) throw new Error('Could not resolve the baseline Git revision.');
    }
  }
  if (!revision) throw new Error('Baseline Git ref not found. Check the ref and set fetch-depth: 0 in actions/checkout.');
  try {
    // Usage follows the local file path. Explicit git: specs start at the repo root.
    const scope = relativeToCwd ? [] : ['--full-tree'];
    const entry = await git('--literal-pathspecs', 'ls-tree', ...scope, revision, '--', path);
    if (!entry.length) throw new MissingBaseline('Baseline file is missing at the selected Git ref.');
    const blob = /^100(?:644|755) blob ([a-f0-9]+)\t/.exec(entry.toString());
    if (!blob) throw new Error('Not a regular file');
    // A ./ path passed to git show would be relative to the caller's directory.
    return await git('show', '--no-textconv', '--no-ext-diff', blob[1]);
  } catch (error) {
    if (error instanceof MissingBaseline) throw error;
    if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw new Error('Git baseline exceeds 2 MB.');
    throw new Error('Could not read the baseline. Use a regular tracked file in the Git revision.');
  }
}

export async function loadBaseline(source, options = {}) {
  if (source.startsWith('git:')) return gitSpec(source, options);
  if (source.startsWith('url:')) {
    try {
      return await (options.request ?? download)(source.slice(4), { signal: options.signal });
    } catch (error) {
      if ([404, 410].includes(error.status)) throw new MissingBaseline('Baseline URL is missing or expired.');
      throw error;
    }
  }
  const match = /^(artifact|release):(.*)$/.exec(source);
  if (match) {
    if (!match[2].trim()) throw new Error(`Provide a name after ${match[1]}:.`);
    return githubBaseline(match[1], match[2], options);
  }
  if (/^[a-z][a-z0-9+.-]+:/i.test(source)) {
    throw new Error('Use a file path or a git:, artifact:, release: or url: baseline.');
  }
  return null;
}
