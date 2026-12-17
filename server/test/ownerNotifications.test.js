import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes, createHmac } from 'node:crypto';
import { EventEmitter } from 'node:events';
const secret = randomBytes(32).toString('hex');
const settings = { secret, sleep: async () => {}, record: () => {} };
import { notifyAffectedOwners, queueAffectedOwners } from '../src/services/ownerNotifications.js';

const client = (id, name, ownerName, ownerContact) => ({
  id, name, owner_name: ownerName, owner_contact: ownerContact,
});
const change = (patch, affectedClients) => ({
  type: 'field_removed',
  severity: 'breaking',
  method: 'GET',
  path: '/users',
  location: 'response',
  field: 'id',
  message: 'Response id was removed',
  ...patch,
  affected_clients: affectedClients,
});
const comparison = {
  id: 12,
  project_id: 7,
  from_spec_id: 3,
  to_spec_id: 4,
  result: {
    changes: [
      change({}, [client(1, 'Web', 'Alice', 'alice@example.test')]),
      change({}, [
        client(1, 'Web', 'Alice', 'alice@example.test'),
        client(2, 'Mobile', 'Alice', 'alice@example.test'),
      ]),
      change({ field: 'name', message: 'Response name was removed' }, [
        client(2, 'Mobile', 'Alice', 'alice@example.test'),
        client(3, 'Admin', 'Bob', 'bob@example.test'),
      ]),
      change({ severity: 'safe' }, [client(4, 'Docs', 'Casey', 'casey@example.test')]),
    ],
  },
};

test('posts one idempotent event with one entry per affected owner and deduplicated changes', async () => {
  let request;
  const result = await notifyAffectedOwners(comparison, {
    ...settings, webhookUrl: 'https://notify.example.test/events',
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, status: 202 };
    },
  });

  assert.deepEqual(result, { status: 'sent', owner_count: 2 });
  assert.equal(request.url, 'https://notify.example.test/events');
  assert.equal(request.options.method, 'POST');
  assert.equal(request.options.redirect, 'error');
  assert.equal(request.options.headers['Idempotency-Key'], 'breakcheck-comparison-12');
  const body = JSON.parse(request.options.body);
  assert.equal(body.event, 'breakcheck.comparison.affected');
  assert.equal(body.comparison_id, 12);
  assert.deepEqual(body.owners.map(owner => owner.owner_contact), [
    'alice@example.test',
    'bob@example.test',
  ]);
  assert.deepEqual(body.owners[0].affected_clients.map(affected => affected.name), ['Web', 'Mobile']);
  assert.equal(body.owners[0].affected_clients[0].breaking_changes.length, 1);
  assert.equal(body.owners[0].affected_clients[1].breaking_changes.length, 2);
});

test('does not call the webhook when no affected owner has a breaking change', async () => {
  let calls = 0;
  const result = await notifyAffectedOwners({
    ...comparison,
    result: { changes: [change({ severity: 'safe' }, [client(4, 'Docs', 'Casey', 'casey@example.test')])] },
  }, {
    ...settings, webhookUrl: 'https://notify.example.test/events',
    fetchImpl: async () => { calls++; },
  });

  assert.deepEqual(result, { status: 'not_needed', owner_count: 0 });
  assert.equal(calls, 0);
});

test('reports missing, invalid, and rejected webhook configurations explicitly', async () => {
  const missing = await notifyAffectedOwners(comparison, { webhookUrl: '' });
  assert.deepEqual(missing, { status: 'not_configured', owner_count: 2 });

  let calls = 0;
  const invalid = await notifyAffectedOwners(comparison, {
    webhookUrl: 'http://notify.example.test/events',
    fetchImpl: async () => { calls++; },
  });
  assert.deepEqual(invalid, {
    status: 'failed', owner_count: 2, reason: 'invalid_configuration',
  });
  assert.equal(calls, 0);

  const rejected = await notifyAffectedOwners(comparison, {
    ...settings, webhookUrl: 'https://notify.example.test/events',
    fetchImpl: async () => ({ ok: false, status: 503 }),
  });
  assert.deepEqual(rejected, { status: 'failed', owner_count: 2, reason: 'http_503' });
});


test('signs timestamp and exact bytes; retries use stable event identity and record outcomes', async () => {
  const requests = [], records = [], waits = [];
  const result = await notifyAffectedOwners(comparison, {
    ...settings, webhookUrl: 'https://notify.example.test/events',
    now: () => (1700000000 + requests.length) * 1000,
    sleep: async ms => waits.push(ms), record: event => records.push(event),
    fetchImpl: async (url, options) => {
      requests.push(options);
      return { ok: requests.length === 3, status: requests.length === 3 ? 200 : 503 };
    },
  });
  assert.equal(result.status, 'sent');
  assert.deepEqual(waits, [1000, 5000]);
  assert.deepEqual(records.map(r => r.status), ['retrying', 'retrying', 'sent']);
  assert.deepEqual(records.map(r => r.attempt), [1, 2, 3]);
  for (const request of requests) {
    const timestamp = request.headers['X-BreakCheck-Timestamp'];
    const expected = createHmac('sha256', secret).update(`${timestamp}.${request.body}`).digest('hex');
    assert.equal(request.headers['X-BreakCheck-Signature'], `sha256=${expected}`);
    assert.equal(request.body, requests[0].body);
    assert.equal(request.headers['Idempotency-Key'], 'breakcheck-comparison-12');
    assert.notEqual(expected, createHmac('sha256', secret).update(`${timestamp}.${request.body} `).digest('hex'));
  }
  assert.notEqual(requests[0].headers['X-BreakCheck-Timestamp'], requests[1].headers['X-BreakCheck-Timestamp']);
  assert.ok(!JSON.stringify(records).includes('alice@example.test'));
});

test('missing signing secret prevents sending owner data', async () => {
  let calls = 0;
  const result = await notifyAffectedOwners(comparison, {
    webhookUrl: 'https://notify.example.test/events', secret: '',
    fetchImpl: async () => { calls++; },
  });
  assert.equal(result.reason, 'invalid_configuration');
  assert.equal(calls, 0);
});

test('slow webhook starts only after response finishes and failures stop after three attempts', async () => {
  const response = new EventEmitter();
  let calls = 0, release;
  const blocked = new Promise(resolve => { release = resolve; });
  let completed;
  const done = new Promise(resolve => { completed = resolve; });
  const queued = queueAffectedOwners(comparison, response, {
    ...settings, webhookUrl: 'https://notify.example.test/events',
    fetchImpl: async () => { calls++; await blocked; throw new DOMException('timeout', 'TimeoutError'); },
    record: event => { if (event.status === 'failed') completed(event); },
  });
  assert.deepEqual(queued, { status: 'queued', owner_count: 2 });
  assert.equal(calls, 0);
  response.emit('finish');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 1);
  release();
  assert.equal((await done).reason, 'timeout');
  assert.equal(calls, 3);
});

test('HTTP response completes while webhook delivery remains unresolved', async () => {
  const { default: express } = await import('express');
  const { once } = await import('node:events');
  const app = express();
  let release, delivered;
  const blocked = new Promise(resolve => { release = resolve; });
  const done = new Promise(resolve => { delivered = resolve; });
  app.post('/compare', (req, res) => {
    const notifications = queueAffectedOwners(comparison, res, {
      ...settings, webhookUrl: 'https://notify.example.test/events',
      fetchImpl: async () => { await blocked; return { ok: true }; },
      record: delivered,
    });
    res.status(201).json({ comparison, notifications });
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/compare`, {
      method: 'POST', signal: AbortSignal.timeout(1000),
    });
    assert.equal(response.status, 201);
    assert.equal((await response.json()).notifications.status, 'queued');
  } finally {
    release();
    await done;
    await new Promise(resolve => server.close(resolve));
  }
});

test('Slack receives plain text changes and a dashboard link without HMAC', async () => {
  const result = await notifyAffectedOwners({ ...comparison, result: { ...comparison.result,
    summary: {breaking:3, safe:1} } }, {
    ...settings, secret: null, webhookUrl:'https://hooks.example.test/slack',
    dashboard:'https://example.test', format:'slack',
    fetchImpl: async (_, {headers, body}) => {
      assert.equal(headers['X-BreakCheck-Signature'], undefined);
      assert.match(body, /3 breaking.*Response id.*report=12/);
      return {ok:true};
    },
  });
  assert.equal(result.status, 'sent');
});
