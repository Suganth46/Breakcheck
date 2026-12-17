import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compareSpecs, parseOpenApi } from '@breakcheck/engine';

function readFixture(name) {
  const file = new URL(`../test/fixtures/public/${name}`, import.meta.url);
  const references = new Set();
  const document = JSON.parse(readFileSync(file, 'utf8'), (key, value) => {
    if (key === '$ref') references.add(value);
    return value;
  });

  // Check every retained link, including components not reached from an operation.
  for (const ref of references) {
    const match = /^#\/components\/([\w.-]+)\/([\w.-]+)$/.exec(ref);
    assert.ok(match, `${name}: expected a local component reference, got ${ref}`);
    const [, group, key] = match;
    assert.ok(Object.hasOwn(document.components?.[group] ?? {}, key), `${name}: missing ${ref}`);
  }

  const { endpoints, schemas } = parseOpenApi(document);
  assert.ok(endpoints.length > 0, `${name}: no operations parsed`);
  assert.ok(schemas.some(schema => schema.ref !== undefined), `${name}: no schema references parsed`);
  return document;
}

const [baseline, current = baseline] = process.argv.slice(2);
const report = compareSpecs(readFixture(baseline), readFixture(current));
console.log(JSON.stringify(report, null, 2));
