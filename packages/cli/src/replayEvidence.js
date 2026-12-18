import { createHash } from 'node:crypto';
import { lstat, readFile, realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import { validateIdentifiers, verdict } from './replay.js';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const outcomes = ['pass', 'fail', 'missing'];
const columns = ['version', 'client', 'test', 'revision', 'method', 'path', 'status', 'mediaType',
  'baselineId', 'candidateId', 'before', 'after', 'verdict'];

export function replayDocument(baselineBytes, candidateBytes, results) {
  return { version: 1, baseline: digest(baselineBytes), candidate: digest(candidateBytes), results };
}

function check(condition) {
  if (!condition) throw new Error('Invalid replay metadata.');
}

function identity({ client, test, revision, method, path, status, mediaType }) {
  return JSON.stringify([client, test, revision, method, path, status, mediaType.toLowerCase()]);
}

export async function readReplay(file) {
  const path = resolve(file);
  const limit = 64 * 1024;
  if (!/^[\w./-]+$/.test(file) || file.startsWith('/') || file.split('/').includes('..')
    || await realpath(file) !== path) throw new Error('Use a relative replay file without symlinks.');
  const info = await lstat(file);
  if (!info.isFile() || info.size > limit) throw new Error('Expected a replay file up to 64 KB.');
  const bytes = await readFile(file);
  let doc;
  try { doc = JSON.parse(bytes.toString('utf8')); }
  catch { throw new Error('Expected a JSON replay report.'); }
  check(bytes.length <= limit && doc?.version === 1 && Object.keys(doc).length === 4);
  check([doc.baseline, doc.candidate].every(value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)));
  check(Array.isArray(doc.results) && doc.results.length <= 100);
  const seen = new Set();
  for (const row of doc.results) {
    check(row?.version === 1 && Object.keys(row).every(key => columns.includes(key)));
    validateIdentifiers(row);
    check(row.revision && outcomes.includes(row.before) && outcomes.includes(row.after));
    check(row.verdict === verdict(row.before, row.after) && !seen.has(identity(row)));
    seen.add(identity(row));
  }
  return doc;
}

// A digest binds a claim to these bytes. It does not authenticate the producer.
export function correlate(doc, clients, baseline, candidate, operations) {
  if (doc.baseline !== digest(baseline) || doc.candidate !== digest(candidate)) {
    return { unusable: doc.results.length, mismatch: true, rows: [] };
  }
  const tests = new Map();
  for (const client of clients) {
    for (const usage of client.field_usage) {
      const source = usage.source;
      if (usage.location !== 'response' || !source?.commit || !usage.status || !usage.mediaType) continue;
      const key = identity({ ...usage, client: client.name, test: source.test, revision: source.commit });
      tests.set(key, source);
    }
  }
  const rows = [];
  const tested = new Set();
  for (const row of doc.results) {
    const source = tests.get(identity(row));
    if (!source || !operations.every(spec => spec.endpoints.some(endpoint =>
      endpoint.method === row.method && endpoint.path === row.path &&
      endpoint.responses.some(response => response.status === row.status &&
        response.content.some(media => media.mediaType.toLowerCase() === row.mediaType.toLowerCase()))))) continue;
    tested.add(row.client);
    rows.push({ ...row, source });
  }
  const unusable = doc.results.length - rows.length;
  for (const client of clients) {
    if (!tested.has(client.name)) rows.push({ client: client.name, verdict: 'untested' });
  }
  return { unusable, rows };
}
