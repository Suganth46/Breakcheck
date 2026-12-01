import { Router } from 'express';
import { authenticateApiKey } from '../middleware/apiKey.js';
import { checkSpec } from '../services/ci.js';

export const ciRouter = Router();
ciRouter.post('/check', authenticateApiKey, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await checkSpec(req.apiKey, req.body));
});
