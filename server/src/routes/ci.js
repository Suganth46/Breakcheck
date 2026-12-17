import { Router } from 'express';
import { authenticateApiKey } from '../middleware/apiKey.js';
import { validateBody } from '../middleware/validateBody.js';
import { checkSpec } from '../services/ci.js';

export const ciRouter = Router();
ciRouter.post('/check', authenticateApiKey,
  validateBody({ properties: { content: ['object', 'string'], from: 'integer', save_report: 'boolean' }, required: ['content'] }),
  async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(await checkSpec(req.apiKey, req.body));
  });
