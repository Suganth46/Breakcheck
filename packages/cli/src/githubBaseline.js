import { setTimeout as wait } from 'node:timers/promises';
import { fromBufferPromise } from 'yauzl';
import { maxSpecBytes } from '@breakcheck/input';
import { download, MissingBaseline, readLimited } from '@breakcheck/input/download';

async function extractSpec(bytes) {
  let archive;
  try {
    archive = await fromBufferPromise(bytes);
    if (archive.entryCount > 20) throw new Error('Too many entries');
    let spec;
    for await (const entry of archive.eachEntry()) {
      if (entry.fileName.endsWith('/')) continue;
      if (spec || !/\.ya?ml$|\.json$/i.test(entry.fileName)) throw new Error('Expected one spec');
      if (entry.uncompressedSize > maxSpecBytes) throw new Error('Oversized spec');
      spec = await readLimited(await archive.openReadStreamPromise(entry));
    }
    if (spec) return spec;
  } catch {
    // Do not extract files to disk or print untrusted entry names.
  } finally {
    archive?.close();
  }
  throw new Error('Artifact must be a readable ZIP with one JSON or YAML spec up to 2 MB.');
}

async function findArtifact(api, name, runId) {
  if (runId) {
    if (!/^[1-9]\d*$/.test(runId)) throw new Error('run-id must be a positive GitHub Actions run ID.');
    try {
      const result = await api(`/actions/runs/${runId}/artifacts?name=${encodeURIComponent(name)}`);
      return result.artifacts.find(item => item.name === name);
    } catch (error) {
      if (error.status === 404) throw new Error('Workflow run not found. Check run-id and actions: read access.');
      throw error;
    }
  }

  const repo = await api('');
  // Search by artifact name so unrelated workflows cannot hide the last upload.
  for (let page = 1; ; page++) {
    const { artifacts } = await api(`/actions/artifacts?name=${encodeURIComponent(name)}&per_page=100&page=${page}`);
    for (const item of artifacts) {
      const run = item.workflow_run;
      if (item.name !== name || run?.head_branch !== repo.default_branch || run.head_repository_id !== repo.id) continue;
      const details = await api(`/actions/runs/${run.id}`);
      if (details.conclusion === 'success' && !details.event.startsWith('pull_request')) return item;
    }
    if (artifacts.length < 100) return;
  }
}

export async function githubBaseline(kind, name, {
  repository = process.env.GITHUB_REPOSITORY, token = process.env.GITHUB_TOKEN, runId,
  request = download, sleep = wait, signal = AbortSignal.timeout(20000),
} = {}) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository ?? '')) throw new Error('Set GITHUB_REPOSITORY to owner/repo.');
  if (kind === 'artifact' && !token) throw new Error('Artifact downloads require a GitHub token with actions: read.');
  const base = `https://api.github.com/repos/${repository}`;
  const apiOptions = { token, signal, accept: 'application/vnd.github+json' };
  const api = async path => {
    const data = await request(base + path, apiOptions);
    try { return JSON.parse(data); }
    catch { throw new Error('GitHub returned invalid metadata for the baseline.'); }
  };

  if (kind === 'release') {
    let release;
    try {
      release = await api('/releases/latest');
    } catch (error) {
      if (error.status !== 404) throw error;
      // GitHub also returns 404 when a private repository is inaccessible.
      await api('');
      throw new MissingBaseline('No published release exists for the baseline.');
    }
    const asset = release.assets.find(item => item.name === name);
    if (!asset) throw new MissingBaseline('The latest release has no matching baseline asset.');
    return request(`${base}/releases/assets/${asset.id}`, { token, signal, accept: 'application/octet-stream' });
  }

  // GitHub may list a fresh artifact before its ZIP is available.
  const delays = runId && runId === process.env.GITHUB_RUN_ID ? [500, 1000, 2000, 4000] : [];
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    const item = await findArtifact(api, name, runId);
    if (item?.expired) throw new MissingBaseline('Baseline artifact expired. Upload a fresh spec or increase retention-days.');
    if (item) {
      try {
        const zip = await request(`${base}/actions/artifacts/${item.id}/zip`, {
          ...apiOptions, limit: maxSpecBytes + 65536,
        });
        return await extractSpec(zip);
      } catch (error) {
        if (error.status === 410) throw new MissingBaseline('Baseline artifact expired. Upload a fresh spec.');
        if (error.status !== 404) throw error;
      }
    }
    if (attempt >= delays.length) {
      throw new MissingBaseline('Baseline artifact not found. Upload it on push to the default branch or specify a run-id.');
    }
    await sleep(delays[attempt], undefined, { signal });
  }
}
