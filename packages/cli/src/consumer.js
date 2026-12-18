import { isAbsolute, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getCallSites } from 'node:util';
import { parseUsage } from '@breakcheck/input/usage';

// Only pass static operation templates and test labels. Values never enter the manifest.
export function consumerTest({ name, owner, test, method, path, repository, commit, root = process.cwd() }) {
  const fields = new Map();
  const operation = path.replace(/\/:([A-Za-z_]\w*)(?=\/|$)/g, '/{$1}');
  const manifest = () => ({ version: 1, clients: [{ name, owner, usage: [...fields.values()]
    .sort((a,b) => a.field.localeCompare(b.field, 'en')) }] });

  function read(payload, ...segments) {
    let value = payload;
    let field = '';
    for (const segment of segments) {
      if (Number.isSafeInteger(segment) && segment >= 0 && Array.isArray(value)) field += '[]';
      else if (typeof segment === 'string' && /^[A-Za-z_]\w*$/.test(segment)) field += (field ? '.' : '') + segment;
      else throw new Error('Use declared property names and numeric array indexes');
      if (value == null || !Object.hasOwn(value, segment)) throw new Error('Missing fixture field ' + field);
      value = value[segment];
    }
    if (!field) throw new Error('Specify the field being read');
    const { scriptName, lineNumber } = getCallSites(2)[1];
    const caller = isAbsolute(scriptName) ? scriptName : fileURLToPath(scriptName);
    const file = relative(root, caller).split(sep).join('/');
    const source = { test, file, line: lineNumber, repository, commit };
    const entry = { method, path: operation, location: 'response', field, source };
    if (!fields.has(field)) fields.set(field, entry);
    return value;
  }

  function review(declared = []) {
    const usage = manifest();
    if (fields.size) parseUsage(JSON.stringify(usage));
    const observed = usage.clients[0].usage.map(row => row.field);
    return { manifest: usage, added: observed.filter(field => !declared.includes(field)),
      unobserved: declared.filter(field => !fields.has(field)) };
  }
  return { read, review };
}
