import { STATUS_CODES } from 'node:http';

export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);

  const status = Number.isInteger(error.status) && error.status >= 400 && error.status <= 599
    ? error.status
    : 500;

  if (status >= 500) console.error(error.message);

  const message = error.type === 'entity.parse.failed'
    ? 'Invalid JSON'
    : STATUS_CODES[status] ?? 'Request failed';

  return res.status(status).json({ error: message });
}
