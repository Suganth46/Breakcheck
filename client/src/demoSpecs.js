// Fictional fixtures shared by the public comparison and migration rehearsal.
export function users(...fields) {
  const properties = { name: { type: "string" } };
  for (const field of fields) properties[field] = { type: "integer" };
  const schema = { type: "object", properties, required: Object.keys(properties) };
  const operation = {
    parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
    responses: { 200: { description: "User", content: { "application/json": { schema } } } },
  };
  return JSON.stringify({
    openapi: "3.1.0", info: { title: "Users", version: "1" }, paths: { "/users/{id}": { get: operation } },
  }, null, 2);
}

function reader(name, field, version) {
  return { name, version, owner: name + " team", usage: [
    { method: "GET", path: "/users/{id}", location: "response", field },
  ] };
}
export const versions = JSON.stringify({ version: 1, clients: [
  reader("Mobile", "id", "1"), reader("Mobile", "userId", "2"), reader("Admin", "name"),
] }, null, 2);

export const sampleUsage = JSON.stringify({ version: 1, clients: [
  reader("Mobile", "id"), reader("Admin", "name"),
] });
