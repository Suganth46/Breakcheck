import assert from 'node:assert/strict';
import test from 'node:test';
import { validateField } from '../src/FormField.jsx';

test('field validation handles whitespace, limits, invalid text and email format', () => {
  assert.match(validateField('  ', 'App name', 100), /Enter app name/);
  assert.match(validateField('x'.repeat(101), 'App name', 100), /100 characters/);
  assert.equal(validateField('x'.repeat(100), 'App name', 100), '');
  for (const value of ['a\u0000b', 'a\ud800b']) assert.match(validateField(value, 'Owner name', 100), /valid text/);
  assert.equal(validateField(' Asha ', 'Owner name', 100), '');
  assert.match(validateField('user@company', 'Email address', 254, true), /valid email/);
  assert.equal(validateField(' user@company.com ', 'Email address', 254, true), '');
});
