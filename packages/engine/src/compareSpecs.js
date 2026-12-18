import { compareSecurity } from './security.js';
import { compareLimits } from './constraints.js';
import { compareEnums } from './enumValues.js';
import { parseOpenApi } from './parseOpenApi.js';
import { describeSchema, schemaExpression, typeNames } from './schemaView.js';

const anySchema = { kind: 'all', values: [], key: '["all",[]]' };

function indexBy(values, key) {
  return new Map(values.map(value => [key(value), value]));
}

function keys(before, after) {
  return [...new Set([...before.keys(), ...after.keys()])].sort();
}

export function propertyPath(parent, name) {
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return parent ? `${parent}.${name}` : name;
  return `${parent}[${JSON.stringify(name)}]`;
}

export function compareSpecs(fromSpec, toSpec) {
  return compareParsedSpecs(parseOpenApi(fromSpec), parseOpenApi(toSpec));
}

export function compareParsedSpecs(before, after) {
  const changes = [];
  const beforeViews = new Map();
  const afterViews = new Map();

  function report(type, severity, context, field, message, details = {}) {
    changes.push({
      type, severity, ...context, field,
      message: `${context.method} ${context.path} ${context.schemaBranch ? `schema branch ${context.schemaBranch} ` : ''}${message}`,
      ...details,
    });
  }

  function deprecation(before, after, context, field, label) {
    if (!before?.deprecated && after?.deprecated) {
      report('deprecated', 'warning', context, field, label + ' is now deprecated');
    }
    return before?.deprecated && !after ? ' (previously deprecated)' : '';
  }

  function compareSchemas(from, to, context, rootField = '') {
    const stack = [{ from, to, field: rootField, root: true }];
    const active = new Set();
    while (stack.length) {
      const task = stack.pop();
      if (task.exit) {
        active.delete(task.exit);
        continue;
      }
      const details = task.context ?? context;
      let previous = describeSchema(before.schemas, task.from, beforeViews);
      let next = describeSchema(after.schemas, task.to, afterViews);
      const hidden = details.location === 'request' ? 'readOnly' : 'writeOnly';
      if (previous?.[hidden]) previous = null;
      if (next?.[hidden]) next = null;
      if (!previous && !next) continue;
      const field = task.field || '$';

      const note = deprecation(previous, next, details, field, details.location + ' field ' + field);
      if (!previous || !next) {
        const added = Boolean(next);
        const breaking = details.location === 'response' ? !added : added && task.toRequired;
        const noun = task.root ? 'schema' : 'field';
        report(`${noun}_${added ? 'added' : 'removed'}`, breaking ? 'breaking' : 'safe', details,
          field, `${details.location} ${noun} ${field} was ${added ? 'added' : 'removed'}${note}`);
        // An entirely new optional object does not require existing clients to
        // provide its children. Report the containing field once.
        if (!task.root) continue;
      } else {
        const previousTypes = typeNames(previous);
        const nextTypes = typeNames(next);
        if (JSON.stringify(previousTypes) !== JSON.stringify(nextTypes)) {
          // Widening inputs and narrowing outputs preserve old callers for a simple scalar.
          const scalar = previousTypes.filter(type => type !== 'null');
          const nullableOnly = scalar.length === 1 && ['string', 'integer', 'number', 'boolean'].includes(scalar[0])
            && previous.identity.length === 1 && next.identity.length === 1
            && !previous.branches.size && !next.branches.size && !details.schemaBranch
            && nextTypes.filter(type => type !== 'null').join() === scalar[0];
          const request = details.location === 'request';
          const safe = nullableOnly && (request === nextTypes.includes('null'));
          const reason = nullableOnly ? (request ? '. Clients send this value' : '. Clients receive this value') : '';
          report('type_changed', safe ? 'safe' : 'breaking', details, field,
            `${details.location} field ${field} changed type from ${previousTypes.join(' | ')} to ${nextTypes.join(' | ')}${reason}`,
            { before: previousTypes, after: nextTypes });
        }
        if (details.location === 'response' && task.fromRequired !== task.toRequired && !task.root) {
          report(task.toRequired ? 'output_required' : 'output_optional', task.toRequired ? 'safe' : 'breaking',
            details, field, `response field ${field} is now ${task.toRequired ? 'required' : 'optional'}`);
        }
        if (details.location === 'request' && task.fromRequired !== task.toRequired && !task.root) {
          report(task.toRequired ? 'input_required' : 'input_optional', task.toRequired ? 'breaking' : 'safe',
            details, field, `request field ${field} is now ${task.toRequired ? 'required' : 'optional'}`);
        }
      }

      // Track pairs along this path, so shared schemas still report changes at
      // each usage while recursive schemas cannot loop forever.
      const pair = JSON.stringify([previous?.identity ?? null, next?.identity ?? null]);
      if (active.has(pair)) continue;
      if (previous && next) compareLimits(previous.limits, next.limits, details, field, report);
      if (previous && next) compareEnums(previous.enum, next.enum, details, field, report);
      active.add(pair);
      stack.push({ exit: pair });
      const previousProperties = previous?.properties ?? new Map();
      const nextProperties = next?.properties ?? new Map();
      const children = [];
      for (const name of keys(previousProperties, nextProperties)) {
        children.push({
          from: previousProperties.get(name), to: nextProperties.get(name),
          field: propertyPath(task.field, name),
          fromRequired: previous?.required.has(name) ?? false,
          toRequired: next?.required.has(name) ?? false,
        });
      }
      if (previous?.items || next?.items) {
        children.push({ from: previous?.items ?? anySchema, to: next?.items ?? anySchema, field: `${task.field}[]` });
      }
      if (previous?.additionalProperties || next?.additionalProperties) {
        children.push({
          from: previous?.additionalProperties ?? anySchema,
          to: next?.additionalProperties ?? anySchema, field: `${task.field}.*`,
        });
      }
      const tupleLength = Math.max(previous?.prefixItems.length ?? 0, next?.prefixItems.length ?? 0);
      for (let index = 0; index < tupleLength; index += 1) {
        children.push({
          from: previous?.prefixItems[index] ?? previous?.items ?? anySchema,
          to: next?.prefixItems[index] ?? next?.items ?? anySchema,
          field: `${task.field}[${index}]`,
        });
      }
      const previousBranches = previous?.branches ?? new Map();
      const nextBranches = next?.branches ?? new Map();
      for (const keyword of keys(previousBranches, nextBranches)) {
        children.push({
          from: previousBranches.get(keyword), to: nextBranches.get(keyword),
          field: task.field, root: true,
          context: { ...details, schemaBranch: details.schemaBranch ? `${details.schemaBranch}.${keyword}` : keyword },
        });
      }
      for (const child of children) child.context ??= details;
      for (let index = children.length - 1; index >= 0; index -= 1) stack.push(children[index]);
    }
  }

  function compareContent(fromContent, toContent, context, rootField = '') {
    const previous = indexBy(fromContent, value => value.mediaType);
    const next = indexBy(toContent, value => value.mediaType);
    for (const mediaType of keys(previous, next)) {
      const from = previous.get(mediaType);
      const to = next.get(mediaType);
      const details = { ...context, mediaType };
      if (!from || !to) {
        const added = Boolean(to);
        report(added ? 'media_type_added' : 'media_type_removed', added ? 'safe' : 'breaking', details,
          rootField || '$', `${context.location} media type ${mediaType} was ${added ? 'added' : 'removed'}`);
        continue;
      }
      compareSchemas(schemaExpression(from.schema), schemaExpression(to.schema), details, rootField);
    }
  }

  function compareParameters(from, to, context) {
    const parameterKey = parameter => JSON.stringify([parameter.in, parameter.name]);
    const previous = indexBy(from, parameterKey);
    const next = indexBy(to, parameterKey);
    for (const key of keys(previous, next)) {
      const oldParameter = previous.get(key);
      const newParameter = next.get(key);
      const parameter = newParameter ?? oldParameter;
      const details = { ...context, location: 'request', parameterIn: parameter.in };
      if (parameter.in === 'header') details.headerName = parameter.name;
      const note = deprecation(oldParameter, newParameter, details, parameter.name, parameter.in + ' parameter ' + parameter.name);
      if (!oldParameter || !newParameter) {
        const added = Boolean(newParameter);
        const breaking = added && parameter.required;
        report(added ? 'parameter_added' : 'parameter_removed', breaking ? 'breaking' : 'safe',
          details, parameter.name,
          `${parameter.in} parameter ${parameter.name} was ${added ? 'added' : 'removed'}${breaking ? ' and is required' : ''}${note}`);
        continue;
      }
      if (oldParameter.required !== newParameter.required) {
        report(newParameter.required ? 'input_required' : 'input_optional', newParameter.required ? 'breaking' : 'safe',
          details, parameter.name, `${parameter.in} parameter ${parameter.name} is now ${newParameter.required ? 'required' : 'optional'}`);
      }
      compareSchemas(schemaExpression(oldParameter.schema), schemaExpression(newParameter.schema), details, parameter.name);
      compareContent(oldParameter.content, newParameter.content, details, parameter.name);
    }
  }

  function compareBody(from, to, context) {
    const details = { ...context, location: 'request' };
    if (!from && !to) return;
    if (!from || !to) {
      const added = Boolean(to);
      report(added ? 'request_body_added' : 'request_body_removed', added && to.required ? 'breaking' : 'safe',
        details, '$', `request body was ${added ? 'added' : 'removed'}${added && to.required ? ' and is required' : ''}`);
      return;
    }
    if (from.required !== to.required) {
      report(to.required ? 'input_required' : 'input_optional', to.required ? 'breaking' : 'safe',
        details, '$', `request body is now ${to.required ? 'required' : 'optional'}`);
    }
    compareContent(from.content, to.content, details);
  }

  function compareHeaders(from, to, context) {
    const previous = indexBy(from, header => header.name);
    const next = indexBy(to, header => header.name);
    for (const name of keys(previous, next)) {
      const oldHeader = previous.get(name);
      const newHeader = next.get(name);
      const details = { ...context, headerName: name };
      const field = `header:${name}`;
      if (!oldHeader || !newHeader) {
        report(newHeader ? 'header_added' : 'header_removed', newHeader ? 'safe' : 'breaking',
          details, field, `response header ${name} was ${newHeader ? 'added' : 'removed'}`);
        continue;
      }
      compareSchemas(schemaExpression(oldHeader.schema), schemaExpression(newHeader.schema), details, field);
      compareContent(oldHeader.content, newHeader.content, details, field);
    }
  }

  function compareResponses(from, to, context) {
    const previous = indexBy(from, response => response.status);
    const next = indexBy(to, response => response.status);
    // Clients may handle only the success codes they already know.
    const hasSuccess = from.some(response => /^2\d\d$/.test(response.status));
    for (const status of keys(previous, next)) {
      const oldResponse = previous.get(status);
      const newResponse = next.get(status);
      const details = { ...context, location: 'response', status };
      if (!oldResponse || !newResponse) {
        const added = Boolean(newResponse);
        const extraSuccess = added && hasSuccess && !previous.has('2XX') && /^2(\d\d|XX)$/.test(status);
        const severity = extraSuccess ? 'warning' : added ? 'safe' : 'breaking';
        const reason = extraSuccess ? '. Check that clients handle this success status' : '';
        report(added ? 'response_added' : 'response_removed', severity, details,
          '$', `response ${status} was ${added ? 'added' : 'removed'}${reason}`);
        continue;
      }
      compareContent(oldResponse.content, newResponse.content, details);
      compareHeaders(oldResponse.headers ?? [], newResponse.headers ?? [], details);
    }
  }

  const endpointKey = endpoint => JSON.stringify([endpoint.method, endpoint.path]);
  const previous = indexBy(before.endpoints, endpointKey);
  const next = indexBy(after.endpoints, endpointKey);
  for (const key of keys(previous, next)) {
    const from = previous.get(key);
    const to = next.get(key);
    const endpoint = to ?? from;
    const context = { method: endpoint.method, path: endpoint.path };
    const note = deprecation(from, to, context, null, 'endpoint');
    if (!from || !to) {
      const added = Boolean(to);
      report(added ? 'endpoint_added' : 'endpoint_removed', added ? 'safe' : 'breaking', context,
        null, `endpoint was ${added ? 'added' : 'removed'}${note}`);
      continue;
    }
    compareSecurity(from.security, to.security, context, report);
    compareParameters(from.parameters, to.parameters, context);
    compareBody(from.requestBody, to.requestBody, context);
    compareResponses(from.responses, to.responses, context);
  }

  const summary = { total: changes.length, breaking: 0, warning: 0, safe: 0 };
  for (const change of changes) summary[change.severity]++;
  return { changes, summary };
}
