function containsField(parent, child) {
  return parent === '$' || parent === child
    || child.startsWith(`${parent}.`) || child.startsWith(`${parent}[`);
}

function matchesUsage(change, usage) {
  if (change.method !== usage.method || change.path !== usage.path) return false;
  if (change.type === 'endpoint_removed') return true;
  // Any registered usage establishes that this app calls the endpoint.
  if (change.location === 'request' && ['input_required', 'parameter_added', 'request_body_added', 'field_added'].includes(change.type)) {
    return true;
  }
  if (change.location !== usage.location) return false;
  if (!change.field || change.field === '$') return true;
  // Header names are case-insensitive. Keep nested JSON property names case-sensitive.
  let field = usage.field;
  if (change.headerName) {
    const root = change.location === 'response' ? `header:${change.headerName}` : change.headerName;
    if (field.slice(0, root.length).toLowerCase() === root) field = root + field.slice(root.length);
  }
  return containsField(change.field, field) || containsField(field, change.field);
}

export function addImpactReport(report, clients) {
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
    impact: {
      affected_clients: affectedIds.size,
      warning_changes: warning,
      unmatched_breaking_changes: changes.filter(change =>
        change.severity === 'breaking' && change.affected_clients.length === 0).length,
    },
  };
}
