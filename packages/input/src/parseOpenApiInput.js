import { parse } from 'yaml';
import { validateOpenApi } from '@breakcheck/engine';

export const maxSpecBytes = 2 * 1024 * 1024;

function invalid(message) {
  return Object.assign(new Error(message), { status: 400, expose: true });
}

function assertJsonCompatible(root) {
  const active = new WeakSet();
  const visited = new WeakSet();
  const stack = [{ value: root, exit: false }];

  while (stack.length) {
    const { value, exit } = stack.pop();
    if (exit) {
      active.delete(value);
      visited.add(value);
      continue;
    }

    if (value === null || typeof value === 'string' || typeof value === 'boolean') continue;
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw new TypeError('Expected a finite number');
      continue;
    }
    if (typeof value !== 'object'
        || (!Array.isArray(value)
          && Object.getPrototypeOf(value) !== Object.prototype
          && Object.getPrototypeOf(value) !== null)) {
      throw new TypeError('Unsupported YAML node type');
    }
    if (active.has(value)) throw new TypeError('Cyclic YAML aliases are not supported');
    if (visited.has(value)) continue;

    active.add(value);
    stack.push({ value, exit: true });
    const children = Array.isArray(value) ? value : Object.values(value);
    for (let index = children.length - 1; index >= 0; index -= 1) {
      stack.push({ value: children[index], exit: false });
    }
  }
}

export function parseOpenApiInput(content) {
  let document = content;
  if (typeof content === 'string') {
    let serialized;
    try {
      document = parse(content, { maxAliasCount: 20, logLevel: 'error' });
      assertJsonCompatible(document);
      serialized = JSON.stringify(document);
    } catch {
      throw invalid('Spec content must be valid JSON or YAML');
    }
    if (Buffer.byteLength(serialized, 'utf8') > maxSpecBytes) {
      throw invalid('Parsed OpenAPI spec exceeds 2 MB');
    }
    document = JSON.parse(serialized);
  }
  return validateOpenApi(document);
}
