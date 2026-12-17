import assert from 'node:assert/strict';
import { consumerTest } from '../packages/cli/src/consumer.js';

const checkout = consumerTest({
  name: 'Mobile', owner: 'Mobile team', test: 'checkout selects user',
  method: 'GET', path: '/users/:id',
  repository: process.env.GITHUB_REPOSITORY, commit: process.env.GITHUB_SHA,
});
const fixture = { id: 42, name: 'Example', email: 'example@example.test' };
assert.equal(checkout.read(fixture, 'id'), 42);
const { manifest, added, unobserved } = checkout.review(['name']);
console.error('Review additions', added, 'Keep until reviewed', unobserved);
console.log(JSON.stringify(manifest, null, 2));
