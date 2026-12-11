import { maxFileBytes, validateFile } from "./uploadFiles";

export async function readHarFile(file, endpoints) {
  validateFile(file, "har");
  return suggestHarUsage(await file.text(), endpoints);
}
const maxEntries = 10000;
const maxRequestBodyLength = 2 * 1024 * 1024;
const maxBodyNodes = 50000;

function invalid(message) {
  return Object.assign(new Error(message), { status: 400 });
}

function propertyPath(parent, name) {
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
    return parent ? `${parent}.${name}` : name;
  }
  return `${parent}[${JSON.stringify(name)}]`;
}

function pathMatcher(path) {
  const names = [];
  const escape = (segment) => segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parameter = /\{([^{}]+)\}/g;
  let cursor = 0;
  let pattern = "";
  let match;
  while ((match = parameter.exec(path)) !== null) {
    pattern += `${escape(path.slice(cursor, match.index))}([^/]+)`;
    names.push(match[1]);
    cursor = match.index + match[0].length;
  }
  pattern += escape(path.slice(cursor));
  const trailingSlash = path.endsWith("/") ? "" : "/?";
  return { names, expression: new RegExp(`^${pattern}${trailingSlash}$`) };
}

function addParameterName(fields, name) {
  if (typeof name !== "string" || !name.trim()) return;
  const value = name.trim();
  fields.add(value);
  const dotted = value.replace(/\[([^\]]+)\]/g, ".$1").replace(/^\./, "");
  if (dotted !== value) fields.add(dotted);
}

function collectBodyFields(value, parent, fields, state, depth = 0) {
  if (++state.nodes > maxBodyNodes || depth > 32) {
    throw invalid("A HAR request body is too complex to analyze.");
  }
  if (Array.isArray(value)) {
    if (!value.length) {
      fields.add(parent || "$");
      return;
    }
    for (const item of value) {
      collectBodyFields(item, parent ? `${parent}[]` : "[]", fields, state, depth + 1);
    }
    return;
  }
  if (value !== null && typeof value === "object") {
    const names = Object.keys(value);
    if (!names.length) {
      fields.add(parent || "$");
      return;
    }
    for (const name of names) {
      collectBodyFields(value[name], propertyPath(parent, name), fields, state, depth + 1);
    }
    return;
  }
  fields.add(parent || "$");
}

function addBodyFields(postData, fields, state) {
  if (!postData || typeof postData !== "object") return false;
  const hasBody = (Array.isArray(postData.params) && postData.params.length > 0)
    || (typeof postData.text === "string" && Boolean(postData.text.trim()));
  if (Array.isArray(postData.params)) {
    for (const parameter of postData.params) addParameterName(fields, parameter?.name);
  }
  if (typeof postData.text !== "string" || !postData.text.trim()) return hasBody;
  if (postData.text.length > maxRequestBodyLength) {
    state.skippedBodies += 1;
    return hasBody;
  }
  try {
    collectBodyFields(JSON.parse(postData.text), "", fields, state);
    return hasBody;
  } catch (error) {
    if (error.status === 400) throw error;
  }
  if (/application\/x-www-form-urlencoded/i.test(postData.mimeType ?? "")) {
    for (const [name] of new URLSearchParams(postData.text)) addParameterName(fields, name);
  } else {
    state.skippedBodies += 1;
  }
  return hasBody;
}

function observeRequest(request, url, pathNames, state) {
  const fields = new Set(pathNames);
  const headerNames = new Set();
  for (const [name] of url.searchParams) addParameterName(fields, name);
  for (const parameter of Array.isArray(request.queryString) ? request.queryString : []) {
    addParameterName(fields, parameter?.name);
  }
  const sensitiveHeaders = new Set(["authorization", "proxy-authorization", "cookie", "set-cookie"]);
  for (const header of Array.isArray(request.headers) ? request.headers : []) {
    const name = typeof header?.name === "string" ? header.name.trim() : "";
    if (name && !sensitiveHeaders.has(name.toLowerCase())) {
      headerNames.add(name);
      addParameterName(fields, name);
    }
  }
  for (const cookie of Array.isArray(request.cookies) ? request.cookies : []) {
    addParameterName(fields, cookie?.name);
  }
  const bodyFields = new Set();
  const hasBody = addBodyFields(request.postData, bodyFields, state);
  for (const field of bodyFields) fields.add(field);
  return { fields, headerNames, hasBody };
}

function pathPrefixes(field) {
  const prefixes = [];
  let bracketDepth = 0;
  let quoted = false;
  let escaped = false;
  for (let index = 0; index < field.length; index += 1) {
    const character = field[index];
    if (quoted) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === "\"") quoted = false;
      continue;
    }
    if (character === "\"" && bracketDepth > 0) quoted = true;
    else if (character === "[") {
      if (bracketDepth === 0) prefixes.push(field.slice(0, index));
      bracketDepth += 1;
    } else if (character === "]") bracketDepth -= 1;
    else if (character === "." && bracketDepth === 0) prefixes.push(field.slice(0, index));
  }
  return prefixes;
}

function resolveUsageFields(observed, available, hasBody, headerNames, headerFields) {
  const selected = new Set();
  for (const name of headerNames) {
    const candidate = headerFields.get(name.toLowerCase());
    if (candidate) selected.add(candidate);
  }
  for (const field of observed) {
    if (available.has(field)) {
      selected.add(field);
      continue;
    }
    const prefixes = pathPrefixes(field);
    let matched = false;
    for (let index = prefixes.length - 1; index >= 0; index -= 1) {
      const wildcard = `${prefixes[index]}.*`;
      if (available.has(wildcard)) {
        selected.add(wildcard);
        matched = true;
        break;
      }
    }
    if (matched) continue;
    for (let index = prefixes.length - 1; index >= 0; index -= 1) {
      if (available.has(prefixes[index])) {
        selected.add(prefixes[index]);
        break;
      }
    }
  }
  if (!selected.size && hasBody && available.size === 1 && available.has("$")) {
    selected.add("$");
  }
  return selected;
}

export function suggestHarUsage(text, endpoints) {
  if (typeof text !== "string" || new TextEncoder().encode(text).length > maxFileBytes) {
    throw invalid("Choose a HAR file no larger than 2 MB.");
  }
  let har;
  try {
    har = JSON.parse(text);
  } catch {
    throw invalid("The selected file is not valid HAR JSON.");
  }
  if (!har || typeof har !== "object" || !har.log || !Array.isArray(har.log.entries)) {
    throw invalid("The selected file is not a valid HAR archive.");
  }
  if (har.log.entries.length > maxEntries) {
    throw invalid("The HAR contains too many entries to analyze (maximum 10,000).");
  }
  if (!Array.isArray(endpoints)) {
    throw invalid("Request-field options are unavailable. Reload the API spec and try again.");
  }

  const routes = endpoints.flatMap((endpoint) => {
    if (typeof endpoint?.method !== "string" || typeof endpoint?.path !== "string"
        || !Array.isArray(endpoint.fields)) return [];
    const requestFields = new Set(endpoint.fields
      .filter((field) => field?.location === "request" && typeof field.field === "string")
      .map((field) => field.field));
    const headerFields = new Map();
    for (const field of requestFields) {
      const normalized = field.toLowerCase();
      if (!headerFields.has(normalized)) headerFields.set(normalized, field);
    }
    return [{
      method: endpoint.method.toUpperCase(),
      path: endpoint.path,
      fields: requestFields,
      headerFields,
      ...pathMatcher(endpoint.path),
    }];
  });

  const suggestions = new Map();
  const state = { nodes: 0, skippedBodies: 0 };
  let matchedRequests = 0;
  let unmatchedRequests = 0;
  for (const entry of har.log.entries) {
    const request = entry?.request;
    if (!request || typeof request.method !== "string" || typeof request.url !== "string") {
      unmatchedRequests += 1;
      continue;
    }
    let url;
    try {
      url = new URL(request.url);
    } catch {
      unmatchedRequests += 1;
      continue;
    }
    const method = request.method.toUpperCase();
    const route = routes.find((candidate) => candidate.method === method
      && candidate.expression.test(url.pathname));
    if (!route) {
      unmatchedRequests += 1;
      continue;
    }
    matchedRequests += 1;
    const match = route.expression.exec(url.pathname);
    const pathNames = route.names.filter((_, index) => match?.[index + 1])
      .map((name) => name);
    const observed = observeRequest(request, url, pathNames, state);
    for (const field of resolveUsageFields(
      observed.fields, route.fields, observed.hasBody, observed.headerNames, route.headerFields,
    )) {
      const key = JSON.stringify([method, route.path, "request", field]);
      suggestions.set(key, { method, path: route.path, location: "request", field });
    }
  }

  return {
    suggestions: [...suggestions.values()].sort((left, right) =>
      left.method.localeCompare(right.method)
      || left.path.localeCompare(right.path)
      || left.field.localeCompare(right.field)),
    matchedRequests,
    unmatchedRequests,
    skippedBodies: state.skippedBodies,
  };
}
