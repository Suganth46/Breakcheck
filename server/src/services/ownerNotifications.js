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

export async function notifyAffectedOwners(
  comparison,
  { webhookUrl = process.env.BREAKCHECK_OWNER_WEBHOOK_URL, fetchImpl = globalThis.fetch } = {},
) {
  const owners = getAffectedOwners(comparison);
  if (!owners.length) return { status: 'not_needed', owner_count: 0 };
  if (!webhookUrl) return { status: 'not_configured', owner_count: owners.length };

  const endpoint = validWebhookUrl(webhookUrl);
  if (!endpoint) return { status: 'failed', owner_count: owners.length, reason: 'invalid_configuration' };

  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(webhookTimeoutMs),
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': `breakcheck-comparison-${comparison.id}`,
      },
      body: JSON.stringify({
        event: 'breakcheck.comparison.affected',
        comparison_id: comparison.id,
        project_id: comparison.project_id,
        from_spec_id: comparison.from_spec_id,
        to_spec_id: comparison.to_spec_id,
        owners,
      }),
    });
  } catch (error) {
    return {
      status: 'failed',
      owner_count: owners.length,
      reason: error.name === 'TimeoutError' ? 'timeout' : 'request_failed',
    };
  }

  if (!response.ok) {
    return { status: 'failed', owner_count: owners.length, reason: `http_${response.status}` };
  }
  return { status: 'sent', owner_count: owners.length };
}
