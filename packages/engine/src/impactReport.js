function containsField(parent, child) {
  return parent === '$' || parent === child
    || child.startsWith(`${parent}.`) || child.startsWith(`${parent}[`);
}

// Only exclude a reader when the two variants are demonstrably disjoint.
function overlaps(change, usage) {
  const a = change.status;
  const b = usage.status;
  const known = /^[1-5](?:\d\d|XX)$/;
  if (typeof a === 'string' && typeof b === 'string' && known.test(a) && known.test(b) && a !== b &&
      (a[0] !== b[0] || (!a.endsWith('XX') && !b.endsWith('XX')))) return false;
  const type = change.mediaType?.split(';', 1)[0].trim().toLowerCase();
  return !usage.mediaType || !type || !/^[\w!#$&^.+-]+\/[\w!#$&^.+-]+$/.test(type) ||
    type === usage.mediaType.toLowerCase();
}

function matchesUsage(change, usage) {
  if (change.method !== usage.method || change.path !== usage.path) return false;
  if (change.field === null) return true;
  // Any registered usage establishes that this app calls the endpoint.
  if (change.location === 'request' && ['input_required', 'parameter_added', 'request_body_added', 'field_added'].includes(change.type)) {
    return true;
  }
  if (change.location !== usage.location) return false;
  if (change.location === 'response' && !overlaps(change, usage)) return false;
  if (!change.field || change.field === '$') return true;
  // Header names are case-insensitive. Keep nested JSON property names case-sensitive.
  let field = usage.field;
  if (change.headerName) {
    const root = change.location === 'response' ? `header:${change.headerName}` : change.headerName;
    if (field.slice(0, root.length).toLowerCase() === root) field = root + field.slice(root.length);
  }
  return containsField(change.field, field) || containsField(field, change.field);
}

// The caller supplies the comparison clock so historical reports never age in place.
function evidence(client, matched, now) {
  const { revision = null, verified_at = null } = client.review ?? {};
  const age = now - Date.parse(verified_at);
  const fresh = Boolean(revision && client.field_usage.length && age >= 0 && age <= 30 * 86400000);
  return {
    name: client.name, source: client.source ?? 'manual', revision, verified_at, fresh,
    state: matched ? 'matched' : fresh ? 'reviewed' : 'unknown',
  };
}

export function addImpactReport(report, clients, now) {
  const affectedIds = new Set();
  const changes = report.changes.map(change => {
    const affectedClients = [];
    if (change.severity === 'breaking' || change.severity === 'warning') {
      for (const client of clients) {
        const usage = client.field_usage.filter(entry => matchesUsage(change, entry));
        if (!usage.length) continue;
        affectedIds.add(client.id);
        affectedClients.push({
          id: client.id, name: client.name,
          owner_name: client.owner_name, owner_contact: client.owner_contact,
          reason: change.message,
          field_usage: usage.map(entry => ({ ...entry })),
        });
      }
    }
    return { ...change, affected_clients: affectedClients };
  });
  const warning = report.summary?.warning ?? changes.filter(change => change.severity === 'warning').length;
  return {
    ...report,
    summary: { ...report.summary, warning },
    changes,
    ...(now !== undefined && {
      coverage: clients.map(client => evidence(client, affectedIds.has(client.id), now)),
    }),
    impact: {
      affected_clients: affectedIds.size,
      warning_changes: warning,
      unmatched_breaking_changes: changes.filter(change =>
        change.severity === 'breaking' && change.affected_clients.length === 0).length,
    },
  };
}
