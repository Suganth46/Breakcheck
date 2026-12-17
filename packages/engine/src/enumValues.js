// Keep JSON types distinct and ignore key order in object-valued enums.
function valueKey(value) {
  return JSON.stringify(value, (_, item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    return Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]));
  });
}

export function enumValues(values) {
  return values && new Map(values.map(value => [valueKey(value), value]));
}

// An absent enum leaves the value unrestricted. allOf narrows, alternatives widen.
export function combineEnums(views, kind) {
  const sets = views.map(view => view.enum).filter(Boolean);
  if (!sets.length) return undefined;
  if (kind === 'any' && sets.length !== views.length) return undefined;
  if (sets.length === 1) return sets[0];

  if (kind === 'any') {
    const union = new Map();
    for (const values of sets) {
      for (const [key, value] of values) union.set(key, value);
    }
    return union;
  }
  const intersection = new Map(sets[0]);
  for (const values of sets.slice(1)) {
    for (const key of intersection.keys()) {
      if (!values.has(key)) intersection.delete(key);
    }
  }
  return intersection;
}

export function compareEnums(previous, next, context, field, report) {
  if (!previous && !next) return;
  const request = context.location === 'request';
  const narrow = request ? 'breaking' : 'safe';
  const widen = request ? 'safe' : 'warning';
  const target = context.parameterIn ? `${context.parameterIn} parameter` : 'field';
  const label = !request && context.headerName
    ? `response header ${field.slice('header:'.length)}`
    : `${context.location} ${target} ${field}`;

  // No enum means any value of the declared type, not an empty set.
  if (!previous || !next) {
    const restricted = Boolean(next);
    report(restricted ? 'enum_restricted' : 'enum_unrestricted', restricted ? narrow : widen,
      context, field, `${label} ${restricted ? 'now has an enum restriction' : 'no longer has an enum restriction'}`,
      { enumValues: [...(next ?? previous).values()] });
    return;
  }

  for (const key of [...previous.keys()].sort()) {
    if (!next.has(key)) {
      report('enum_value_removed', narrow, context, field,
        `${label} lost enum value ${key}`, { enumValue: previous.get(key) });
    }
  }
  for (const key of [...next.keys()].sort()) {
    if (!previous.has(key)) {
      report('enum_value_added', widen, context, field,
        `${label} gained enum value ${key}`, { enumValue: next.get(key) });
    }
  }
}
