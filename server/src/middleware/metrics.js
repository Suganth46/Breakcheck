import { randomUUID, timingSafeEqual } from 'node:crypto';

const routes = new Map();
let failures = 0;
export function webhookFailed() { failures++; }

export function observe(req, res, next) {
  req.id = randomUUID();
  res.set('X-Request-Id', req.id);
  const start = performance.now();
  res.once('finish', () => {
    // Express route templates never contain user-supplied paths or query strings.
    const route = String(req.route?.path ?? 'unmatched');
    const seconds = (performance.now() - start) / 1000;
    const method = req.route ? req.method : 'OTHER';
    const key = method + ' ' + route;
    const row = routes.get(key) ?? { method, route, count: 0, sum: 0 };
    row.count++;
    row.sum += seconds;
    row.id = req.id;
    routes.set(key, row);
    console.info(JSON.stringify({event:'request', requestId:req.id, method:req.method, route,
      status:res.statusCode, seconds}));
  });
  next();
}

export function metrics(req, res) {
  const secret = process.env.METRICS_TOKEN;
  if (secret || process.env.NODE_ENV === 'production') {
    const expected = Buffer.from('Bearer ' + secret);
    const actual = Buffer.from(req.get('Authorization') ?? '');
    if (!secret || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      return res.sendStatus(404);
    }
  }
  const lines = ['# TYPE breakcheck_webhook_failures_total counter',
    'breakcheck_webhook_failures_total ' + failures];
  for (const row of routes.values()) {
    const labels = `{route=${JSON.stringify(row.route)},method="${row.method}"}`;
    // A bounded correlation sample avoids creating one time series per request.
    lines.push('# Last request ' + row.id,
      'breakcheck_requests_total' + labels + ' ' + row.count,
      'breakcheck_request_duration_seconds_sum' + labels + ' ' + row.sum,
      'breakcheck_request_duration_seconds_count' + labels + ' ' + row.count);
    if (row.method === 'POST' && ['/:id/comparisons', '/check', '/api/sandbox'].includes(row.route)) {
      lines.push('breakcheck_comparison_duration_seconds_sum' + labels + ' ' + row.sum,
        'breakcheck_comparison_duration_seconds_count' + labels + ' ' + row.count);
    }
  }
  res.set('Cache-Control','no-store').type('text/plain; version=0.0.4').send(lines.join('\n') + '\n');
}
