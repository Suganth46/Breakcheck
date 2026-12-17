import { parentPort, workerData } from 'node:worker_threads';
import { parseOpenApiInput } from '@breakcheck/input';
import { compareSpecs } from '@breakcheck/engine';

try {
  const result = compareSpecs(parseOpenApiInput(workerData.from), parseOpenApiInput(workerData.to));
  if (JSON.stringify(result).length > 2000000) throw new Error();
  parentPort.postMessage({result});
} catch (error) {
  parentPort.postMessage({error: error.expose ? error.message : 'Unable to compare these specs.'});
}
