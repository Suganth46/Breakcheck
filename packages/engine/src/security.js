// Alternatives are OR. Schemes within one alternative are AND.
export function security(requirements, schemes, resolve) {
  const choices = requirements.map(requirement => Object.keys(requirement).sort().map(name => {
    const scheme = Object.hasOwn(schemes, name) ? resolve(schemes[name], 'Security scheme') : {};
    const { type, name: key, in: location, openIdConnectUrl, flows } = scheme;
    const endpoints = Object.keys(flows ?? {}).sort().map(flow =>
      [flow, flows[flow].authorizationUrl, flows[flow].tokenUrl]);
    const signature = JSON.stringify([type, key, location, scheme.scheme, openIdConnectUrl, endpoints]);
    return { name, signature, scopes: [...new Set(requirement[name])].sort() };
  }));
  return choices.length ? choices : [[]];
}

function accepts(previous, next) {
  return previous.every(old => next.some(option => option.every(required =>
    old.some(item => item.name === required.name && item.signature === required.signature
      && required.scopes.every(scope => item.scopes.includes(scope))))));
}

function describe(choices) {
  return choices.map(option => option.map(({name, scopes}) =>
    scopes.length ? name + ' (' + scopes.join(', ') + ')' : name).join(' and ') || 'anonymous').join(' or ');
}

export function compareSecurity(previous = [[]], next = [[]], context, report) {
  const compatible = accepts(previous, next);
  if (compatible && accepts(next, previous)) return;
  const a = describe(previous);
  const b = describe(next);
  report('security_changed', compatible ? 'safe' : 'breaking', context, null,
    a === b ? 'security scheme changed for ' + a : 'security changed from ' + a + ' to ' + b);
}
