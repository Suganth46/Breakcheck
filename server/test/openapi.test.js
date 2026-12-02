import assert from 'node:assert/strict';
import test from 'node:test';
import { validateOpenApi } from '../src/services/openapi.js';
import { validateOpenApi as sharedValidator } from '../src/services/openapi.mjs';

for (const version of ['3.0.0', '3.0.3', '3.0.12', '3.1.0', '3.1.1', '3.1.99']) {
  test(`accepts OpenAPI ${version} without changing the spec`, () => {
    const spec = { openapi: version, paths: {} };
    assert.equal(validateOpenApi, sharedValidator);
    assert.equal(validateOpenApi(spec), spec);
  });
}
for (const version of ['banana', '2.0', '3', '3.0', '3.2.0', '4.0.0', '3.0.x', '3.1.-1', '3.1.01', '3.1.0-beta', '3.1.0+build', ' 3.1.0', '3.1.0\n']) {
  test(`rejects unsupported version ${JSON.stringify(version)}`, () => {
    assert.throws(() => validateOpenApi({ openapi: version, paths: {} }), {
      status: 400, expose: true, message: 'Unsupported OpenAPI version. Use OpenAPI 3.0.x or 3.1.x.',
    });
  });
}
test('explains Swagger 2.0 rejection', () => {
  assert.throws(() => validateOpenApi({ swagger: '2.0', paths: {} }), {
    status: 400, expose: true, message: 'Swagger 2.0 is not supported. Use OpenAPI 3.0.x or 3.1.x.',
  });
});
test('still rejects malformed spec structure', () => {
  for (const spec of [null, [], {}, { openapi: 3, paths: {} }, { openapi: '3.0.3', paths: [] }]) {
    assert.throws(() => validateOpenApi(spec), { status: 400 });
  }
});
