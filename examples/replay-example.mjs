import { readFile } from 'node:fs/promises';
import { replay } from '../packages/cli/src/replay.js';
import { mobile } from '../client/src/userAssertions.js';

const { example } = JSON.parse(await readFile(process.argv[2], 'utf8'));
if (example?.reason) throw new Error(example.reason);
if (example?.field !== 'id') throw new Error('Expected the Users id example');
console.log(await replay({ ...example, client: 'Mobile', test: 'read user' }, mobile));
