import { parse } from 'yaml';
import { validateOpenApi } from './openapi.js';

const maxSpecBytes = 2 * 1024 * 1024;

function invalid(message) {
  return Object.assign(new Error(message), { status: 400, expose: true });
}

export function parseOpenApiInput(content) {
  let document = content;
  if (typeof content === 'string') {
    let serialized;
    try {
      document = parse(content, { maxAliasCount: 20 });
      serialized = JSON.stringify(document, (_key, value) => {
        if (typeof value === 'number' && !Number.isFinite(value)) {
          throw new TypeError('OpenAPI values must be finite JSON numbers');
        }
        return value;
      });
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
