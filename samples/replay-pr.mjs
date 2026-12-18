import { readFile } from 'node:fs/promises';
import { consumerTest } from '../packages/cli/src/consumer.js';
import { replay } from '../packages/cli/src/replay.js';
import { replayDocument } from '../packages/cli/src/replayEvidence.js';
import { original, replacement } from '../client/src/userAssertions.js';

const revision = process.env.GITHUB_SHA;
if (!revision) throw new Error('Set GITHUB_SHA to the tested revision.');
const operation = { method:'GET', path:'/users/{id}' };
const variant = { status:'200', mediaType:'application/json' };
const clients = [];
const results = [];
for (const [client, field] of [['Mobile','id'], ['Admin','name']]) {
  const test = 'read user ' + field;
  const recorder = consumerTest({ ...operation, name:client, owner:client + ' team', test,
    repository:process.env.GITHUB_REPOSITORY, commit:revision });
  const result = await replay({ ...operation, ...variant, client, test, revision,
    baselineId:'original', candidateId:'replacement', baseline:original, candidate:replacement },
    response => recorder.read(response, field) === original[field]);
  const [registration] = recorder.review().manifest.clients;
  Object.assign(registration.usage[0], variant);
  clients.push(registration);
  results.push(result);
}
clients.push({name:'Web',owner:'Web team',usage:[{ ...operation, location:'response', field:'name' }]});
const evidence = replayDocument(await readFile('samples/users-v1.json'), await readFile('samples/users-v2.json'), results);
console.log(JSON.stringify({ manifest:{ version:1, clients }, evidence }, null, 2));
