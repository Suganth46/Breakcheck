import { parseOpenApiInput } from '@breakcheck/input';
import { parseUsage } from '@breakcheck/input/usage';
import { addImpactReport, compareSpecs } from '@breakcheck/engine';

function check(condition, message) {
  if (!condition) throw Object.assign(new Error(message), { status: 400, expose: true });
}

export function preview({ from, to, usage, rollout }, now) {
  const before = parseOpenApiInput(from);
  const after = parseOpenApiInput(to);
  const direct = compareSpecs(before, after);
  if (usage === undefined && !rollout) return { result: direct };
  const clients = parseUsage(usage);
  const result = addImpactReport(direct, clients, now);
  if (!rollout) return { result };

  const { transition, oldField, newField, retired = [] } = rollout;
  check(typeof transition === 'string' && oldField && newField, 'Choose both fields and a transition spec.');
  check(Array.isArray(retired) && retired.every(id => clients.some(client => client.id === id)),
    'Choose a registered version to retire.');
  const bridge = parseOpenApiInput(transition);
  const introduce = compareSpecs(before, bridge);
  const remove = compareSpecs(bridge, after);
  const matches = (report, type, field) => report.changes.filter(c =>
    c.location === 'response' && c.type === type && c.field === field);
  const operation = c => JSON.stringify([c.method, c.path, c.status, c.mediaType]);
  const pairs = [
    matches(direct, 'field_removed', oldField), matches(direct, 'field_added', newField),
    matches(introduce, 'field_added', newField), matches(remove, 'field_removed', oldField),
  ];
  check(pairs.every(group => group.length === 1) && new Set(pairs.flat().map(operation)).size === 1,
    'Select one response rename on the same operation. The transition must serve both fields.');
  const active = clients.filter(client => !retired.includes(client.id));
  return {
    result,
    rollout: {
      versions: clients.map(({ id, name }) => ({ id, name })),
      introduce: addImpactReport(introduce, clients, now),
      remove: addImpactReport(remove, active, now),
    },
  };
}
