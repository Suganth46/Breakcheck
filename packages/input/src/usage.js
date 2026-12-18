import { parse } from 'yaml';

const methods = ['GET','PUT','POST','DELETE','HEAD','PATCH','OPTIONS','TRACE'];

function check(condition, message) {
  if (!condition) throw Object.assign(new Error('Usage file: ' + message), { status: 400, expose: true });
}

function keys(value, allowed, label) {
  check(value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).every(key => allowed.includes(key)), label + ' expects only ' + allowed.join(', '));
}

function text(value, label) {
  check(typeof value === 'string' && value.length <= 300 && value.trim() && !/[\x00-\x1f]/.test(value),
    label + ' must be non-empty, single-line text (max 300 characters)');
  return value.trim();
}

function sourceInfo(source, at) {
  keys(source, ['test','file','line','repository','commit'], at + '.source');
  const { file, line, repository, commit } = source;
  const test = text(source.test, at + '.test');
  check(typeof file === 'string' && /^[\w./-]+$/.test(file)
    && file.split('/').every(part => part && part !== '.' && part !== '..'), at + ' needs a relative test file');
  check(Number.isSafeInteger(line) && line > 0, at + ' needs a positive line number');
  check(repository === undefined || (typeof repository === 'string' && /^[\w-]+\/[\w.-]+$/.test(repository)
    && !repository.endsWith('/..') && !repository.endsWith('/.')), at + ' needs owner/repository');
  check(commit === undefined || (typeof commit === 'string' && /^[a-f0-9]{40}$/.test(commit)), at + ' needs a full commit SHA');
  return { test, file, line, repository, commit };
}

export function parseUsage(source) {
  let doc;
  try { doc = parse(source, { maxAliasCount: 0, logLevel: 'error' }); }
  catch { check(false, 'expected JSON or YAML without aliases'); }
  keys(doc, ['version','clients'], 'root');
  check(doc.version === 1 && Array.isArray(doc.clients) && doc.clients.length, 'expected version 1 and at least one client');
  const names = new Set();
  return doc.clients.map((client, index) => {
    const label = 'clients[' + index + ']';
    keys(client, ['name','owner','usage','review','version'], label);
    const app = text(client.name, label + '.name');
    const name = client.version === undefined ? app : app + ' ' + text(client.version, label + '.version');
    check(!names.has(name.toLowerCase()), 'duplicate client at ' + label);
    names.add(name.toLowerCase());
    const owner = text(client.owner, label + '.owner');
    check(Array.isArray(client.usage) && client.usage.length, label + ' needs at least one usage');
    const seen = new Set();
    const usage = client.usage.map((row, i) => {
      const at = label + '.usage[' + i + ']';
      keys(row, ['method','path','location','field','source'], at);
      const { method, location } = row;
      const path = text(row.path, at + '.path');
      const field = text(row.field, at + '.field');
      check(methods.includes(method), at + ' needs an uppercase HTTP method');
      check(/^\/(?!\/)(?:[^\s?#{}]|\{[^\/{}\s?#]+\})*$/.test(path), at + ' needs a path template without query or fragment');
      check(['request','response'].includes(location), at + ' location must be request or response');
      const key = JSON.stringify([method,path,location,field]);
      check(!seen.has(key), 'duplicate field usage at ' + at);
      seen.add(key);
      const source = row.source === undefined ? null : sourceInfo(row.source, at);
      return { method, path, location, field, ...(source && { source }) };
    });
    let review;
    if (client.review !== undefined) {
      keys(client.review, ['revision','verified_at'], label + '.review');
      const revision = text(client.review.revision, label + '.review.revision');
      const verified_at = client.review.verified_at;
      check(typeof verified_at === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{3})?Z$/.test(verified_at)
        && Number.isFinite(Date.parse(verified_at))
        && new Date(verified_at).toISOString().slice(0, 19) === verified_at.slice(0, 19), 'expected a UTC verification timestamp');
      review = { revision, verified_at };
    }
    return { id: index + 1, name, review, source: usage.some(row => row.source) ? 'test' : 'manifest', owner_name: owner, owner_contact: '', field_usage: usage };
  });
}
