import { metrics, observe } from './middleware/metrics.js';
import { sandbox } from './routes/sandbox.js';
import { readShare } from './controllers/share.js';
import { ciRouter } from './routes/ci.js';
import express from 'express';
import cors from 'cors';
import { corsOptions } from './config/cors.js';
import helmet from 'helmet';
import { healthRouter } from './routes/health.js';
import { authRouter } from './routes/auth.js';
import { projectsRouter } from './routes/projects.js';
import { errorHandler } from './middleware/errorHandler.js';

const trustProxyHopsText = process.env.TRUST_PROXY_HOPS ?? '0';
if (!/^(0|[1-9]\d*)$/.test(trustProxyHopsText)
    || !Number.isSafeInteger(Number(trustProxyHopsText))) {
  throw new Error('TRUST_PROXY_HOPS must be a non-negative safe integer');
}

export const app = express();
app.set('trust proxy', Number(trustProxyHopsText));
app.use(observe);
app.use(helmet());
app.get('/metrics', metrics);
app.use(cors(corsOptions));
app.use(express.json({ limit: '2mb' }));
app.use(healthRouter);
app.post('/api/sandbox', ...sandbox);
app.post('/api/shared/:report', readShare);
app.use('/api/auth', authRouter);
app.use('/api/projects', projectsRouter);
app.use('/api/ci', ciRouter);
app.use((req, res, next) => {
  const error = new Error('Not Found');
  error.status = 404;
  next(error);
});
app.use(errorHandler);
