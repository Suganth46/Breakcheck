import { parentPort, workerData } from 'node:worker_threads';
import { preview } from './preview.js';

try {
  const report = preview(workerData, Date.now());
  if (Buffer.byteLength(JSON.stringify(report)) > 2000000) throw new Error();
  parentPort.postMessage(report);
} catch (error) {
  parentPort.postMessage({error: error.expose ? error.message : 'Unable to compare these specs.'});
}
