import assert from 'node:assert/strict';
import test from 'node:test';
import { notifyAffectedOwners } from '../src/services/ownerNotifications.js';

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
    webhookUrl: 'https://notify.example.test/events',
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
    webhookUrl: 'https://notify.example.test/events',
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
    webhookUrl: 'https://notify.example.test/events',
    fetchImpl: async () => ({ ok: false, status: 503 }),
  });
  assert.deepEqual(rejected, { status: 'failed', owner_count: 2, reason: 'http_503' });
});
