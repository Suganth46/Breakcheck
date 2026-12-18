// Run only in a consumer's own test process. The report contains no fixtures or errors.
async function outcome(assertion, fixture) {
  if (fixture === undefined) return 'missing';
  const copy = structuredClone(fixture);
  try {
    const result = await assertion(copy);
    return result === false ? 'fail' : 'pass';
  } catch {
    return 'fail';
  }
}

export function verdict(before, after) {
  if (before !== 'pass' || after === 'missing') return 'inconclusive';
  return after === 'fail' ? 'regression' : 'passed';
}

export function validateIdentifiers({ client, test, method, path, status, mediaType, baselineId, candidateId, revision }) {
  const label = value => typeof value === 'string' && /^[\w][\w .-]{0,99}$/.test(value);
  if (![client, test, baselineId, candidateId].every(label) || baselineId === candidateId
    || typeof method !== 'string' || !/^(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS|TRACE)$/.test(method)
    || typeof path !== 'string' || !/^\/(?!\/)[\w{}./-]{0,299}$/.test(path)
    || typeof status !== 'string' || !/^[1-5]\d\d$/.test(status)
    || typeof mediaType !== 'string' || !/^[\w.+-]+\/[\w.+-]+$/.test(mediaType)
    || (revision !== undefined && (typeof revision !== 'string' || !/^[a-f0-9]{40}$/.test(revision)))) {
    throw new Error('Expected static replay identifiers, an exact response variant and a test function.');
  }
}

export async function replay(metadata, assertion) {
  validateIdentifiers(metadata);
  if (typeof assertion !== 'function') throw new Error('Expected a test function.');
  const { client, test, method, path, status, mediaType, baselineId, candidateId, baseline, candidate, revision } = metadata;
  const before = await outcome(assertion, baseline);
  const after = await outcome(assertion, candidate);
  return { version: 1, client, test, method, path, status, mediaType, baselineId, candidateId,
    ...(revision && { revision }), before, after, verdict: verdict(before, after) };
}
