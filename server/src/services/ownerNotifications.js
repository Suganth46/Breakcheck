import { webhookFailed } from '../middleware/metrics.js';
import { createHmac } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const webhookTimeoutMs = 5000;

function getAffectedOwners(comparison) {
  const owners = new Map();
  for (const change of comparison.result.changes) {
    if (change.severity !== 'breaking') continue;

    const details = Object.fromEntries(
      ['type', 'method', 'path', 'location', 'field', 'message']
        .filter(field => change[field] !== undefined)
        .map(field => [field, change[field]]),
    );
    const changeKey = JSON.stringify(details);
    for (const client of change.affected_clients ?? []) {
      let owner = owners.get(client.owner_contact);
      if (!owner) {
        owner = {
          owner_contact: client.owner_contact,
          owner_names: new Set(),
          clients: new Map(),
        };
        owners.set(client.owner_contact, owner);
      }
      owner.owner_names.add(client.owner_name);

      let affectedClient = owner.clients.get(client.id);
      if (!affectedClient) {
        affectedClient = { id: client.id, name: client.name, breaking_changes: new Map() };
        owner.clients.set(client.id, affectedClient);
      }
      affectedClient.breaking_changes.set(changeKey, details);
    }
  }

  return [...owners.values()].map(owner => ({
    owner_contact: owner.owner_contact,
    owner_names: [...owner.owner_names],
    affected_clients: [...owner.clients.values()].map(client => ({
      id: client.id,
      name: client.name,
      breaking_changes: [...client.breaking_changes.values()],
    })),
  }));
}

function validWebhookUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function prepare(comparison, webhookUrl, secret, format, dashboard) {
  const owners = getAffectedOwners(comparison);
  if (!owners.length) return { status: 'not_needed', owner_count: 0 };
  if (!webhookUrl) return { status: 'not_configured', owner_count: owners.length };
  const endpoint = validWebhookUrl(webhookUrl);
  if (endpoint && format === 'slack' && validWebhookUrl(dashboard)) {
    const { summary, changes } = comparison.result;
    const url = new URL('/projects/' + comparison.project_id + '?tab=compare&report=' + comparison.id, dashboard);
    const text = changes.filter(c => c.severity === 'breaking').slice(0, 5)
      .map(c => c.message.slice(0, 300)).join('\n');
    const title = `BreakCheck · ${summary.breaking} breaking, ${summary.warning ?? 0} warnings, ${summary.safe} safe`;
    const body = JSON.stringify({ text: title, blocks: [
      { type: 'section', text: { type: 'plain_text', text: title + '\n' + text } },
      { type: 'section', text: { type: 'mrkdwn', text: '<' + url.href + '|Open comparison>' } },
    ] });
    return { status: 'queued', owner_count: owners.length, endpoint, body };
  }
  if (!endpoint || format !== 'json' || typeof secret !== 'string' || Buffer.byteLength(secret) < 32) {
    return { status: 'failed', owner_count: owners.length, reason: 'invalid_configuration' };
  }
  return { status: 'queued', owner_count: owners.length, endpoint, body: JSON.stringify({
    event: 'breakcheck.comparison.affected',
    comparison_id: comparison.id,
    project_id: comparison.project_id,
    from_spec_id: comparison.from_spec_id,
    to_spec_id: comparison.to_spec_id,
    owners,
  }) };
}

export async function notifyAffectedOwners(comparison, {
  webhookUrl = process.env.BREAKCHECK_OWNER_WEBHOOK_URL,
  secret = process.env.BREAKCHECK_WEBHOOK_SECRET,
  format = process.env.BREAKCHECK_WEBHOOK_FORMAT || 'json', dashboard = process.env.BREAKCHECK_DASHBOARD_URL,
  fetchImpl = globalThis.fetch, sleep = delay, now = Date.now,
  record = event => console.info(JSON.stringify(event)),
} = {}) {
  const event = prepare(comparison, webhookUrl, secret, format, dashboard);
  if (event.status !== 'queued') return event;
  const id = `breakcheck-comparison-${comparison.id}`;
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (attempt > 1) await sleep(attempt === 2 ? 1000 : 5000);
    const timestamp = String(Math.floor(now() / 1000));
    const signature = format === 'json' && createHmac('sha256', secret).update(`${timestamp}.${event.body}`).digest('hex');
    let reason;
    try {
      const response = await fetchImpl(event.endpoint, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(webhookTimeoutMs),
        headers: {
          'Content-Type': 'application/json',
          ...(signature && { 'Idempotency-Key': id,
          'X-BreakCheck-Timestamp': timestamp, 'X-BreakCheck-Signature': `sha256=${signature}` }),
        },
        body: event.body,
      });
      if (!response.ok) reason = `http_${response.status}`;
      // Never read or log the receiver's response body.
      if (response.body) await response.body.cancel();
    } catch (error) {
      reason = error.name === 'TimeoutError' ? 'timeout' : 'request_failed';
    }
    if (reason && attempt === 3) webhookFailed();
    record({ event: 'breakcheck.webhook.delivery', comparison_id: comparison.id,
      attempt, status: reason ? (attempt < 3 ? 'retrying' : 'failed') : 'sent',
      ...(reason ? { reason } : {}) });
    if (!reason) return { status: 'sent', owner_count: event.owner_count };
    if (attempt === 3) return { status: 'failed', owner_count: event.owner_count, reason };
  }
}

export function queueAffectedOwners(comparison, response, options = {}) {
  // Capture configuration now so all retries use the same destination and secret.
  const settings = { webhookUrl: process.env.BREAKCHECK_OWNER_WEBHOOK_URL,
    secret: process.env.BREAKCHECK_WEBHOOK_SECRET,
    format: process.env.BREAKCHECK_WEBHOOK_FORMAT || 'json', dashboard: process.env.BREAKCHECK_DASHBOARD_URL, ...options };
  const event = prepare(comparison, settings.webhookUrl, settings.secret, settings.format, settings.dashboard);
  if (event.status !== 'queued') return event;
  response.once('finish', () => {
    setImmediate(() => {
      void notifyAffectedOwners(comparison, settings).catch(() => {
        console.error(JSON.stringify({ event: 'breakcheck.webhook.delivery',
          comparison_id: comparison.id, status: 'failed', reason: 'delivery_error' }));
      });
    });
  });
  return { status: 'queued', owner_count: event.owner_count };
}
