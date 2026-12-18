import { Worker } from 'node:worker_threads';
import { rateLimit } from 'express-rate-limit';
import { validateBody } from '../middleware/validateBody.js';

let active = 0;
export const sandbox = [
  rateLimit({limit:15, windowMs:60000, message:{error:'Please wait a minute and try again.'}}),
  validateBody({properties:{from:'string', to:'string', usage:'string', rollout:'object'}, required:['from','to']}),
  async (req,res) => {
    if (active >= 3) return res.status(429).json({error:'Sandbox busy. Try again soon.'});
    // Bound public comparisons independently of the API event loop.
    const worker = new Worker(new URL('../services/sandbox.js', import.meta.url), {
      workerData:req.body, resourceLimits:{maxOldGenerationSizeMb:64},
    });
    active++;
    const timeout = setTimeout(() => worker.terminate(), 4000);
    try {
      const report = await new Promise(resolve => {
        worker.once('message', resolve);
        worker.once('error', () => resolve(null));
        worker.once('exit', () => resolve(null));
      });
      res.set('Cache-Control','no-store').status(report?.result ? 200 : 400)
        .json(report ?? {error:'Comparison exceeded sandbox limits.'});
    } finally {
      clearTimeout(timeout);
      active--;
    }
  },
];
