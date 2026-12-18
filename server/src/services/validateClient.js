import { responseSelectors } from '@breakcheck/input/usage';

const methods = new Set(['GET', 'PUT', 'POST', 'DELETE', 'OPTIONS', 'HEAD', 'PATCH', 'TRACE']);

function invalid(message) {
  return Object.assign(new Error(message), { status: 400, expose: true });
}

function text(value, label, maxLength = Infinity) {
  if (typeof value !== 'string' || !value.trim() || value.includes('\u0000')) {
    throw invalid(`${label} must be non-empty text without null characters`);
  }
  // A UTF-8 round trip detects unpaired surrogates that JSONB cannot store.
  if (Buffer.from(value, 'utf8').toString('utf8') !== value) {
    throw invalid(`${label} must contain valid Unicode`);
  }
  const normalized = value.trim();
  if (normalized.length > maxLength) throw invalid(`${label} must be at most ${maxLength} characters`);
  return normalized;
}

export function validateClient(body, requireFieldUsage = false) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw invalid('Client details must be an object');
  }
  const name = text(body.name, 'name', 100);
  const ownerName = text(body.owner_name, 'owner_name', 100);
  const ownerContact = text(body.owner_contact, 'owner_contact', 500);
  const usage = body.field_usage === undefined && !requireFieldUsage ? [] : body.field_usage;
  if (!Array.isArray(usage)) throw invalid('field_usage must be an array');

  const seen = new Set();
  const fieldUsage = usage.map(entry => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw invalid('Each field usage must be an object');
    }
    const method = text(entry.method, 'method').toUpperCase();
    const path = text(entry.path, 'path');
    const location = text(entry.location, 'location');
    const field = text(entry.field, 'field');
    if (!methods.has(method)) throw invalid('Unsupported HTTP method');
    if (!path.startsWith('/')) throw invalid('path must start with /');
    if (!['request', 'response'].includes(location)) throw invalid('location must be request or response');
    const selectors = responseSelectors(entry, location, field);
    const key = JSON.stringify([method, path, location, field, selectors]);
    if (seen.has(key)) throw invalid('Duplicate field usage');
    seen.add(key);
    return { method, path, location, field, ...selectors };
  });

  const version = body.reviewed_version === undefined ? null : text(body.reviewed_version, 'reviewed_version', 100);
  if (version && !fieldUsage.length) throw invalid('Review requires at least one usage entry');
  const review = version && { revision: version, verified_at: new Date().toISOString() };
  return { ...(review && { review }), name, owner_name: ownerName, owner_contact: ownerContact, field_usage: fieldUsage };
}
