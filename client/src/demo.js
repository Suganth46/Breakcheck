// The hosted visitor flow and deployment checks use the same project setup.
export async function createDemoProject(request, token, samples) {
  const send = (path, body, method = "POST") => request(path, { token, method, body });
  const { project } = await send("/projects", { name: "Users API" });
  const path = `/projects/${project.id}`;
  const upload = content => send(`${path}/specs`, { version: content.info.version, content });
  const { spec: from } = await upload(samples[0]);
  await send(`${path}/baseline`, { spec_id: from.id }, "PUT");
  await send(`${path}/clients`, {
    name: "Mobile App", owner_name: "Alex Chen", owner_contact: "alex@example.test",
    field_usage: [{ method: "GET", path: "/users/{id}", location: "response", field: "id" }],
  });
  const { spec: to } = await upload(samples[1]);
  const { comparison } = await send(`${path}/comparisons`, { from: from.id, to: to.id });
  return { project, comparison };
}
