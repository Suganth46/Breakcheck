import { responseSelectors } from '@breakcheck/input/usage';
import { describeSchema, parseOpenApi, schemaExpression } from '@breakcheck/engine';

function propertyPath(parent, name) {
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return parent ? `${parent}.${name}` : name;
  return `${parent}[${JSON.stringify(name)}]`;
}

export function buildUsageOptions(content) {
  const { endpoints, schemas } = parseOpenApi(content);
  const cache = new Map();
  let visited = 0;
  return endpoints.map(endpoint => {
    const fields = new Map();
    const scoped = new Map();
    function add(location, field) {
      fields.set(JSON.stringify([location, field]), { location, field });
    }
    function walk(id, location, root = '', variant) {
      const stack = [{ expression: schemaExpression(id), field: root, ancestors: new Set() }];
      while (stack.length) {
        if (++visited > 20000) throw Object.assign(new Error('Spec is too complex for the field picker'), { status: 400, expose: true });
        const { expression, field, ancestors } = stack.pop();
        const view = describeSchema(schemas, expression, cache);
        if (!view || view[location === 'request' ? 'readOnly' : 'writeOnly']) continue;
        add(location, field || '$');
        if (variant) {
          const row = { location, field: field || '$', ...variant };
          scoped.set(JSON.stringify(row), row);
        }
        const identity = JSON.stringify(view.identity);
        if (ancestors.has(identity)) continue;
        const next = new Set([...ancestors, identity]);
        const push = (child, path) => stack.push({ expression: child, field: path, ancestors: next });
        for (const [name, child] of view.properties) push(child, propertyPath(field, name));
        if (view.items) push(view.items, `${field}[]`);
        if (view.additionalProperties) push(view.additionalProperties, `${field}.*`);
        view.prefixItems.forEach((child, index) => push(child, `${field}[${index}]`));
        for (const child of view.branches.values()) push(child, field);
      }
    }
    // Whole-response usage also registers callers of endpoints with no schema.
    add('response', '$');
    for (const parameter of endpoint.parameters) {
      add('request', parameter.name);
      walk(parameter.schema, 'request', parameter.name);
      for (const media of parameter.content) walk(media.schema, 'request', parameter.name);
    }
    if (endpoint.requestBody) {
      add('request', '$');
      for (const media of endpoint.requestBody.content) walk(media.schema, 'request');
    }
    for (const response of endpoint.responses) {
      for (const media of response.content) {
        // Wildcard or unusual content types remain available as broad registrations.
        let variant;
        try {
          variant = responseSelectors({ status: response.status, mediaType: media.mediaType }, 'response', '$');
        } catch (error) {
          if (error.status !== 400) throw error;
        }
        walk(media.schema, 'response', '', variant);
      }
      for (const header of response.headers) {
        const field = `header:${header.name}`;
        add('response', field);
        walk(header.schema, 'response', field);
        for (const media of header.content) walk(media.schema, 'response', field);
      }
    }
    return { method: endpoint.method, path: endpoint.path, scopedFields: [...scoped.values()], fields: [...fields.values()].sort((a, b) =>
      a.location.localeCompare(b.location) || a.field.localeCompare(b.field)) };
  });
}
