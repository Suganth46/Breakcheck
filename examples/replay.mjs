import { replay } from '../packages/cli/src/replay.js';
import { original, replacement, mobile, admin, fallback } from '../client/src/userAssertions.js';

const pair = {
  method: 'GET', path: '/users/{id}', status: '200', mediaType: 'application/json',
  baselineId: 'original', candidateId: 'replacement', baseline: original, candidate: replacement,
};
const results = [];
for (const [client, assertion] of Object.entries({ Mobile: mobile, Admin: admin, Fallback: fallback })) {
  results.push(await replay({ ...pair, client, test: 'read user' }, assertion));
}
console.log(JSON.stringify(results, null, 2));
