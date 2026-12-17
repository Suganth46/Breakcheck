import { combineLimits } from './constraints.js';
import { combineEnums, enumValues } from './enumValues.js';

const allTypes = ['array', 'boolean', 'integer', 'null', 'number', 'object', 'string'];

export function schemaExpression(id) {
  return id === null || id === undefined ? null : { kind: 'schema', id, key: String(id) };
}

function group(kind, expressions) {
  const values = [...new Map(expressions.filter(Boolean).map(value => [value.key, value])).values()];
  values.sort((a, b) => a.key.localeCompare(b.key));
  if (values.length === 1) return values[0];
  return { kind, values, key: JSON.stringify([kind, values.map(value => value.key)]) };
}

function emptyView() {
  return {
    types: new Set(allTypes), required: new Set(), properties: new Map(),
    items: null, additionalProperties: null, prefixItems: [],
    readOnly: false, writeOnly: false, identity: [], branches: new Map(),
  };
}

function combine(views, kind) {
  if (!views.length) return emptyView();
  const result = emptyView();
  result.types = new Set(views[0].types);
  result.deprecated = kind === 'all' ? views.some(v => v.deprecated) : views.every(v => v.deprecated);
  result.limits = combineLimits(views, kind);
  result.enum = combineEnums(views, kind);
  result.required = new Set(views[0].required);
  result.readOnly = views[0].readOnly;
  result.writeOnly = views[0].writeOnly;

  for (const view of views.slice(1)) {
    if (kind === 'all') {
      result.types = new Set([...result.types].filter(type => view.types.has(type)));
      for (const name of view.required) result.required.add(name);
      result.readOnly ||= view.readOnly;
      result.writeOnly ||= view.writeOnly;
    } else {
      for (const type of view.types) result.types.add(type);
      result.required = new Set([...result.required].filter(name => view.required.has(name)));
      result.readOnly &&= view.readOnly;
      result.writeOnly &&= view.writeOnly;
    }
  }

  const names = new Set(views.flatMap(view => [...view.properties.keys()]));
  for (const name of [...names].sort()) {
    result.properties.set(name, group(kind, views.map(view => view.properties.get(name))));
  }
  for (const keyword of ['items', 'additionalProperties']) {
    const expressions = views.map(view => view[keyword]).filter(Boolean);
    if (expressions.length) result[keyword] = group(kind, expressions);
  }
  const branchNames = new Set(views.flatMap(view => [...view.branches.keys()]));
  for (const keyword of branchNames) {
    result.branches.set(keyword, group(kind, views.map(view => view.branches.get(keyword))));
  }
  const length = views.reduce((maximum, view) => Math.max(maximum, view.prefixItems.length), 0);
  for (let index = 0; index < length; index += 1) {
    result.prefixItems.push(group(kind, views.map(view => view.prefixItems[index])));
  }
  result.identity = [...new Set(views.flatMap(view => view.identity))].sort((a, b) => a - b);
  return result;
}

function ownView(node, id) {
  const view = emptyView();
  if (node.allowed === false) view.types.clear();
  if (node.types?.length) {
    view.types = new Set(node.types);
    // JSON Schema's number type also accepts integers.
    if (view.types.has('number')) view.types.add('integer');
  }
  view.deprecated = node.deprecated;
  view.limits = node.limits;
  view.enum = enumValues(node.enum);
  view.required = new Set(node.required ?? []);
  view.properties = new Map((node.properties ?? []).map(property =>
    [property.name, schemaExpression(property.schema)]));
  for (const name of view.required) {
    if (!view.properties.has(name)) view.properties.set(name, group('all', []));
  }
  view.items = schemaExpression(node.items);
  view.additionalProperties = schemaExpression(node.additionalProperties);
  view.prefixItems = (node.prefixItems ?? []).map(schemaExpression);
  view.readOnly = node.readOnly ?? false;
  view.writeOnly = node.writeOnly ?? false;
  for (const keyword of ['if', 'then', 'else', 'not']) {
    if (node[keyword] !== undefined) view.branches.set(keyword, schemaExpression(node[keyword]));
  }
  const isAlias = node.ref !== undefined && Object.keys(node).every(key =>
    key === 'ref' || (Array.isArray(node[key]) && node[key].length === 0)
    || node[key] === false);
  if (!isAlias) view.identity = [id];
  return view;
}

// Resolve only the current schema level. Child fields stay as expressions,
// allowing the comparison walker to handle recursive properties separately.
export function describeSchema(schemas, expression, cache = new Map()) {
  if (!expression) return null;
  const stack = [{ expression }];
  const active = new Set();
  let encounteredCycle = false;
  let lastResult;
  while (stack.length) {
    const frame = stack[stack.length - 1];
    if (!frame.children) {
      if (cache.has(frame.expression.key)) {
        stack.pop();
        lastResult = cache.get(frame.expression.key);
        continue;
      }
      if (active.has(frame.expression.key)) {
        encounteredCycle = true;
        stack.pop();
        lastResult = emptyView();
        continue;
      }
      active.add(frame.expression.key);
      const value = frame.expression;
      frame.results = [];
      frame.index = 0;
      frame.kind = value.kind;
      if (value.kind === 'schema') {
        const node = schemas[value.id];
        frame.kind = 'all';
        frame.results.push(ownView(node, value.id));
        frame.children = [schemaExpression(node.ref), ...(node.allOf ?? []).map(schemaExpression)].filter(Boolean);
        for (const keyword of ['oneOf', 'anyOf']) {
          if (node[keyword]) frame.children.push(group('any', node[keyword].map(schemaExpression)));
        }
      } else {
        frame.children = value.values;
      }
    } else if (frame.waiting) {
      frame.results.push(lastResult);
      frame.waiting = false;
    }
    if (frame.index < frame.children.length) {
      frame.waiting = true;
      stack.push({ expression: frame.children[frame.index++] });
      continue;
    }
    lastResult = combine(frame.results, frame.kind);
    if (!encounteredCycle) cache.set(frame.expression.key, lastResult);
    active.delete(frame.expression.key);
    stack.pop();
  }
  return lastResult;
}

export function typeNames(view) {
  if (!view.types.size) return ['never'];
  if (view.types.size === allTypes.length) return ['any'];
  return [...view.types].filter(type => type !== 'integer' || !view.types.has('number')).sort();
}
