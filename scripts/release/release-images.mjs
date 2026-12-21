import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const revision = 'org.opencontainers.image.revision';

function docker(...args) {
  try {
    return execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore','pipe','pipe'], maxBuffer: 16 * 1024 * 1024 }).trim();
  } catch (error) {
    throw new Error(error.stderr || error.message);
  }
}

async function retry(operation, sleep) {
  for (let attempt = 0; ; attempt++) {
    try { return operation(); }
    catch (error) {
      if (attempt >= 2 || !/timeout|timed out|connection reset|\b(429|50[0234])\b/i.test(error.message)) throw error;
      await sleep(1000 * (attempt + 1));
    }
  }
}

export async function releaseImage(phase, { image, tag, commit, build }, run = docker, sleep = wait) {
  const remote = image + ':' + tag;
  const local = image + ':scan';
  const inspect = ref => run('image', 'inspect', '--format', '{{.Id}} {{index .Config.Labels "' + revision + '"}}', ref);

  function lookup() {
    let output;
    try { output = run('pull', remote); }
    catch (error) {
      if (/manifest unknown|manifest_unknown|: not found\s*$/i.test(error.message)) return null;
      throw error;
    }
    const digest = output.match(/Digest: (sha256:[a-f0-9]{64})/)?.[1];
    const [id, source] = inspect(remote).split(' ');
    if (!digest || source !== commit) throw new Error('Unverified or conflicting release tag ' + remote);
    return { id, digest };
  }

  if (phase === 'prepare') {
    // On a retry, scan the previously published image itself.
    const existing = tag && await retry(lookup, sleep);
    if (existing) run('tag', existing.id, local);
    else run('build', '--provenance=false', '--label', revision + '=' + commit, '-t', local, ...build);
    return;
  }
  if (phase !== 'publish' || !tag) throw new Error('Publishing requires a release tag');
  const [id, source] = inspect(local).split(' ');
  if (source !== commit) throw new Error('Unexpected scan image revision');
  const published = await retry(() => {
    // Always look again after a timeout. The previous push may have finished.
    const current = lookup();
    if (current) return current;
    run('tag', id, remote);
    run('push', remote);
    return lookup();
  }, sleep);
  if (published?.id !== id) throw new Error('Manifest differs from the scanned image for ' + remote);
  return image + '@' + published.digest;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const tag = process.env.GITHUB_REF_TYPE === 'tag' ? process.env.GITHUB_REF_NAME : null;
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding:'utf8' }).trim();
  for (const [name, build] of [['API', ['-f','server/Dockerfile','.']], ['CLIENT',['client']]]) {
    const ref = await releaseImage(process.argv[2], { image: process.env[name], tag, commit, build });
    if (ref) appendFileSync(process.env.GITHUB_OUTPUT, name.toLowerCase() + '=' + ref + '\n');
  }
}
