const keys = ['minimum', 'maximum', 'minLength', 'maxLength', 'minItems', 'maxItems', 'pattern', 'format'];

// A numeric exclusive bound (3.1) and a bound with a boolean flag (3.0)
// describe the same limit. Keep the strongest bound for intersections.
function order(key, a, b) {
  if (!a || !b) return Number(!!a) - Number(!!b);
  return (a.value - b.value) * (key.startsWith('min') ? 1 : -1)
    || Number(a.exclusive) - Number(b.exclusive);
}

export function constraints(source) {
  const limits = {};
  for (const key of keys) {
    const value = source[key];
    if (value === 0 && (key === 'minItems' || key === 'minLength')) continue;
    const flag = key === 'minimum' ? source.exclusiveMinimum : key === 'maximum' ? source.exclusiveMaximum : undefined;
    if (value !== undefined) limits[key] = { value, exclusive: flag === true };
    if (typeof flag === 'number') {
      const bound = { value: flag, exclusive: true };
      if (order(key, bound, limits[key]) > 0) limits[key] = bound;
    }
  }
  return Object.keys(limits).length ? limits : undefined;
}

export function combineLimits(views, kind) {
  const result = {};
  for (const key of keys) {
    const all = views.map(v => v.limits?.[key]);
    if (kind === 'any' && all.includes(undefined)) continue;
    const bounds = all.filter(Boolean);
    if (!bounds.length) continue;
    if (kind === 'any' && ['pattern','format'].includes(key) && bounds.some(b => b.value !== bounds[0].value)) continue;
    result[key] = bounds.sort((a,b) => order(key,a,b)).at(kind === 'all' ? -1 : 0);
  }
  return result;
}

function display(bound) {
  if (!bound) return 'unset';
  return JSON.stringify(bound.value) + (bound.exclusive ? ' (exclusive)' : '');
}

export function compareLimits(from, to, context, field, report) {
  for (const key of keys) {
    const a = from?.[key];
    const b = to?.[key];
    if (display(a) === display(b)) continue;
    // Two different patterns or formats can reject values in either direction.
    const changed = a && b && ['pattern', 'format'].includes(key);
    const request = context.location === 'request';
    const risky = changed || (request ? order(key,b,a) > 0 : order(key,b,a) < 0);
    report('constraint_changed', risky ? (request ? 'breaking' : 'warning') : 'safe', context, field,
      `${context.location} field ${field} changed ${key} from ${display(a)} to ${display(b)}`, { keyword: key });
  }
}
