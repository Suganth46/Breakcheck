import assert from 'node:assert/strict';
import test from 'node:test';
import { compareSpecs } from '../src/services/compareSpecs.js';
import { parseOpenApiInput } from '../src/services/parseOpenApiInput.js';

const yaml = `openapi: 3.0.3
paths:
  /users:
    get:
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema:
                type: object
                properties:
                  id:
                    type: integer
`;
const json = {
  openapi: '3.0.3',
  paths: {
    '/users': {
      get: {
        responses: {
          200: {
            description: 'OK',
            content: {
              'application/json': {
                schema: { type: 'object', properties: { id: { type: 'integer' } } },
              },
            },
          },
        },
      },
    },
  },
};

test('YAML and JSON specs produce the same comparison result', () => {
  const before = parseOpenApiInput(yaml);
  const from = { openapi: '3.0.3', paths: {} };
  assert.deepEqual(before, json);
  assert.deepEqual(parseOpenApiInput(JSON.stringify(json)), json);
  assert.deepEqual(compareSpecs(from, before), compareSpecs(from, json));
});

test('malformed, duplicate, cyclic, and non-JSON YAML values return a client error', () => {
  for (const content of [
    'openapi: [',
    'openapi: 3.0.3\nopenapi: 3.1.0\npaths: {}',
    'openapi: 3.0.3\npaths: &paths\n  /users: *paths',
    'openapi: 3.0.3\npaths: {}\nexample: .nan',
    'openapi: 3.0.3\npaths: {}\nexample: !!set\n  key: null',
  ]) {
    assert.throws(() => parseOpenApiInput(content), { status: 400, expose: true });
  }
});
