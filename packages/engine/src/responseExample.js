import { propertyPath } from './compareSpecs.js';

const synthetic = { string: 'sample', number: 1.5, integer: 42, boolean: true };
const annotations = ['title', 'description', 'deprecated', 'example', 'examples', 'default'];
const only = (object, allowed) => Object.keys(object).every(key => allowed.includes(key) || annotations.includes(key));

function shape(document, { path, method, status, mediaType }) {
  const response = document.paths[path]?.[method.toLowerCase()]?.responses?.[status];
  let schema = response?.content?.[mediaType]?.schema;
  if (schema?.$ref && Object.keys(schema).length === 1) {
    const match = /^#\/components\/schemas\/([\w.-]+)$/.exec(schema.$ref);
    schema = match && document.components?.schemas?.[match[1]];
  }
  if (!schema || schema.type !== 'object' || !only(schema, ['type', 'properties', 'required'])) {
    return { reason: 'Expected a flat object without composition or extra constraints.' };
  }
  const keys = Object.keys(schema.properties ?? {}).sort();
  const required = schema.required ?? [];
  if (keys.length > 64 || keys.some(key => key.length > 100) || required.length > 64) {
    return { reason: 'Example exceeds 64 fields or 100 characters per key.' };
  }
  if (!Array.isArray(required) || new Set(required).size !== required.length || !required.every(key => keys.includes(key))) {
    return { reason: 'Unknown required property.' };
  }
  const types = [];
  for (const key of keys) {
    const field = schema.properties[key];
    if (!field || typeof field.type !== 'string' || !Object.hasOwn(synthetic, field.type) || !only(field, ['type'])) {
      return { reason: 'Nested, recursive or constrained fields are unsupported.' };
    }
    types.push([key, field.type]);
  }
  return { types, required };
}

// A witness to a contract change, never a prediction of production traffic.
export function responseExample(before, after, change) {
  const { method, path, status, mediaType, field } = change;
  if (change.type !== 'output_optional' || change.schemaBranch || change.headerName ||
      !/^[1-5]\d\d$/.test(status) || mediaType !== 'application/json') {
    return { reason: 'Choose one exact JSON response and a newly optional property.' };
  }
  const old = shape(before, change);
  if (old.reason) return old;
  const next = shape(after, change);
  if (next.reason) return next;
  // Match the engine's encoded path without interpreting dots or brackets in a key.
  const property = old.required.find(key => propertyPath('', key) === field);
  const remaining = old.required.filter(key => key !== property);
  if (property === undefined || next.required.includes(property) ||
      JSON.stringify(old.types) !== JSON.stringify(next.types) ||
      remaining.length !== next.required.length || !remaining.every(key => next.required.includes(key))) {
    return { reason: 'Expected only one required property to become optional.' };
  }
  const baseline = Object.fromEntries(old.types
    .filter(([key]) => old.required.includes(key))
    .map(([key, type]) => [key, synthetic[type]]));
  const candidate = { ...baseline };
  delete candidate[property];
  return { method, path, status, mediaType, field, baseline, candidate,
    baselineId: 'required', candidateId: 'omitted' };
}
