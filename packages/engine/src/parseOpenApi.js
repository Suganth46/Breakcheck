import { security } from './security.js';
import { constraints } from './constraints.js';
import { validateOpenApi } from './openapi.mjs';

const methods = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];
const schemaTypes = new Set(['object', 'array', 'string', 'number', 'integer', 'boolean', 'null']);

function invalid(message) {
  return Object.assign(new Error(message), { status: 400, expose: true });
}

function object(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw invalid(`${label} must be an object`);
  }
  return value;
}

function array(value, label) {
  if (!Array.isArray(value)) throw invalid(`${label} must be an array`);
  return value;
}

// Only follow own JSON properties. No network or filesystem access is needed.
function localReference(document, reference) {
  if (typeof reference !== 'string' || !reference.startsWith('#')) {
    throw invalid('Only local JSON Pointer references are supported');
  }

  let pointer;
  try {
    pointer = decodeURIComponent(reference.slice(1));
  } catch {
    throw invalid('Invalid reference encoding');
  }
  if (pointer === '') return document;
  if (!pointer.startsWith('/')) throw invalid('Reference must be a local JSON Pointer');

  let value = document;
  for (const part of pointer.slice(1).split('/')) {
    if (/~[^01]|~$/.test(part)) throw invalid('Invalid JSON Pointer escape');
    const key = part.replace(/~1/g, '/').replace(/~0/g, '~');
    if (!value || typeof value !== 'object' || !Object.hasOwn(value, key)) {
      throw invalid('Local reference target does not exist');
    }
    if (Array.isArray(value) && !/^(0|[1-9]\d*)$/.test(key)) {
      throw invalid('Invalid JSON Pointer array index');
    }
    value = value[key];
  }
  return value;
}

export function parseOpenApi(document) {
  validateOpenApi(document);
  const schemas = [];
  const pendingSchemas = [];
  const schemaIds = new Map();
  const swagger = document.swagger === '2.0';
  const supportsSchemaSiblings = document.openapi?.startsWith('3.1.');

  function legacyContent(schema, types = ['application/json']) {
    if (!schema) return [];
    return array(types, 'Media types').map(mediaType => {
      if (typeof mediaType !== 'string') throw invalid('Expected a media type');
      return { mediaType, schema: schemaId(schema) };
    });
  }

  // IDs link to entries in schemas, so recursive schemas stay finite and JSON-safe.
  function schemaId(value) {
    if (typeof value !== 'boolean') object(value, 'Schema');
    if (schemaIds.has(value)) return schemaIds.get(value);
    const id = pendingSchemas.length;
    schemaIds.set(value, id);
    pendingSchemas.push(value);
    return id;
  }

  function resolveObject(value, label) {
    let resolved = object(value, label);
    const visited = new Set();
    const siblings = [];
    while (Object.hasOwn(resolved, '$ref')) {
      if (visited.has(resolved)) throw invalid(`Circular reference in ${label}`);
      visited.add(resolved);
      const { $ref, ...rest } = resolved;
      // Path Item fields may accompany a reference. Reference Object siblings
      // elsewhere are annotations, so they do not replace the referenced object.
      if (label === 'Path item') siblings.push(rest);
      resolved = object(localReference(document, $ref), label);
    }
    let result = { ...resolved };
    for (const sibling of siblings.reverse()) result = { ...result, ...sibling };
    return result;
  }

  function mediaTypes(content = {}) {
    return Object.entries(object(content, 'Content')).sort(([a], [b]) => a.localeCompare(b))
      .map(([mediaType, media]) => {
        object(media, 'Media type');
        return {
          mediaType,
          schema: Object.hasOwn(media, 'schema') ? schemaId(media.schema) : null,
        };
      });
  }

  function responseHeaders(headers = {}) {
    return Object.entries(object(headers, 'Response headers')).map(([name, value]) => {
      const header = resolveObject(value, 'Header');
      return {
        name: name.toLowerCase(),
        schema: swagger ? schemaId(header) : Object.hasOwn(header, 'schema') ? schemaId(header.schema) : null,
        content: mediaTypes(header.content),
      };
    });
  }

  function parameters(values = [], bodies) {
    return array(values, 'Parameters').map((value) => {
      const parameter = resolveObject(value, 'Parameter');
      if (swagger && parameter.in === 'body') {
        bodies.push(parameter);
        return null;
      }
      if (swagger) {
        const { required, ...schema } = parameter;
        parameter.schema = schema;
      }
      if (typeof parameter.name !== 'string' || !parameter.name
          || !['path', 'query', 'header', 'cookie'].includes(parameter.in)) {
        throw invalid('Parameter must have a name and a valid location');
      }
      return {
        ...(parameter.deprecated === true && { deprecated: true }),
        name: parameter.in === 'header' ? parameter.name.toLowerCase() : parameter.name,
        in: parameter.in,
        required: parameter.in === 'path' || parameter.required === true,
        schema: Object.hasOwn(parameter, 'schema') ? schemaId(parameter.schema) : null,
        content: mediaTypes(parameter.content),
      };
    }).filter(Boolean);
  }

  const endpoints = [];
  for (const path of Object.keys(document.paths).sort()) {
    if (path.startsWith('x-')) continue;
    if (!path.startsWith('/')) throw invalid('Endpoint paths must start with /');
    const pathItem = resolveObject(document.paths[path], 'Path item');
    const bodies = [];
    const inherited = parameters(pathItem.parameters, bodies);

    for (const method of methods) {
      if (!Object.hasOwn(pathItem, method)) continue;
      const operation = object(pathItem[method], 'Operation');
      const merged = new Map();
      const inputs = [...bodies];
      for (const parameter of [...inherited, ...parameters(operation.parameters, inputs)]) {
        merged.set(JSON.stringify([parameter.in, parameter.name]), parameter);
      }

      let requestBody = null;
      if (inputs.length) {
        const body = inputs.at(-1);
        requestBody = { required: body.required === true,
          content: legacyContent(body.schema, operation.consumes ?? document.consumes) };
      } else if (Object.hasOwn(operation, 'requestBody')) {
        const body = resolveObject(operation.requestBody, 'Request body');
        requestBody = { required: body.required === true, content: mediaTypes(body.content) };
      }
      const responses = Object.entries(object(operation.responses ?? {}, 'Responses'))
        .filter(([status]) => !status.startsWith('x-'))
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([status, value]) => {
          const response = resolveObject(value, 'Response');
          return { status, content: swagger ? legacyContent(response.schema, operation.produces ?? document.produces) : mediaTypes(response.content), headers: responseHeaders(response.headers) };
        });

      const requirements = array(operation.security ?? document.security ?? [], 'Security');
      for (const item of requirements) {
        for (const scopes of Object.values(object(item, 'Security requirement'))) {
          if (array(scopes, 'Scopes').some(scope => typeof scope !== 'string')) throw invalid('Invalid scope');
        }
      }
      const schemes = document.components?.securitySchemes ?? document.securityDefinitions ?? {};
      endpoints.push({
        ...(requirements.length && { security: security(requirements, schemes, resolveObject) }),
        ...(operation.deprecated === true && { deprecated: true }),
        method: method.toUpperCase(),
        path,
        parameters: [...merged.values()].sort((a, b) =>
          a.in.localeCompare(b.in) || a.name.localeCompare(b.name)),
        requestBody,
        responses,
      });
    }
  }

  // A work queue avoids recursive traversal and expands each schema only once.
  for (let index = 0; index < pendingSchemas.length; index += 1) {
    const source = pendingSchemas[index];
    if (typeof source === 'boolean') {
      schemas.push({ allowed: source });
      continue;
    }
    const node = {};
    if (Object.hasOwn(source, '$ref')) {
      node.ref = schemaId(localReference(document, source.$ref));
      if (!supportsSchemaSiblings) {
        schemas.push(node);
        continue;
      }
    }

    if (source.deprecated === true) node.deprecated = true;
    const limits = constraints(source);
    if (limits) node.limits = limits;
    const types = source.type === undefined ? [] : [].concat(source.type);
    if (types.some((type) => !schemaTypes.has(type))) throw invalid('Invalid schema type');
    if (source.nullable === true && types.length) types.push('null');
    node.types = [...new Set(types)].sort();
    if (Object.hasOwn(source, 'enum')) node.enum = array(source.enum, 'Schema enum');
    if (supportsSchemaSiblings && Object.hasOwn(source, 'const')) node.enum = [source.const];
    node.required = [...new Set(array(source.required ?? [], 'Required fields'))].sort();
    if (node.required.some((name) => typeof name !== 'string')) {
      throw invalid('Required field names must be strings');
    }
    node.properties = Object.entries(object(source.properties ?? {}, 'Properties'))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, value]) => ({ name, schema: schemaId(value) }));
    node.readOnly = source.readOnly === true;
    node.writeOnly = source.writeOnly === true;

    for (const keyword of ['items', 'additionalProperties', 'not', 'if', 'then', 'else']) {
      if (Object.hasOwn(source, keyword)) node[keyword] = schemaId(source[keyword]);
    }
    for (const keyword of ['allOf', 'oneOf', 'anyOf', 'prefixItems']) {
      if (Object.hasOwn(source, keyword)) {
        node[keyword] = array(source[keyword], keyword).map(schemaId);
      }
    }
    schemas.push(node);
  }

  return { endpoints, schemas };
}
