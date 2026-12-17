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

export function parseUsage(source) {
  let doc;
  try { doc = parse(source, { maxAliasCount: 0, logLevel: 'error' }); }
  catch { check(false, 'expected JSON or YAML without aliases'); }
  keys(doc, ['version','clients'], 'root');
  check(doc.version === 1 && Array.isArray(doc.clients) && doc.clients.length, 'expected version 1 and at least one client');
  const names = new Set();
  return doc.clients.map((client, index) => {
    const label = 'clients[' + index + ']';
    keys(client, ['name','owner','usage'], label);
    const name = text(client.name, label + '.name');
    check(!names.has(name.toLowerCase()), 'duplicate client at ' + label);
    names.add(name.toLowerCase());
    const owner = text(client.owner, label + '.owner');
    check(Array.isArray(client.usage) && client.usage.length, label + ' needs at least one usage');
    const seen = new Set();
    const usage = client.usage.map((row, i) => {
      const at = label + '.usage[' + i + ']';
      keys(row, ['method','path','location','field'], at);
      const { method, location } = row;
      const path = text(row.path, at + '.path');
      const field = text(row.field, at + '.field');
      check(methods.includes(method), at + ' needs an uppercase HTTP method');
      check(/^\/(?!\/)(?:[^\s?#{}]|\{[^\/{}\s?#]+\})*$/.test(path), at + ' needs a path template without query or fragment');
      check(['request','response'].includes(location), at + ' location must be request or response');
      const key = JSON.stringify([method,path,location,field]);
      check(!seen.has(key), 'duplicate field usage at ' + at);
      seen.add(key);
      return { method, path, location, field };
    });
    return { id: index + 1, name, owner_name: owner, owner_contact: '', field_usage: usage };
  });
}
