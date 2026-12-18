import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import React, { act } from "react";
import { create } from "react-test-renderer";
import { ClientRegistry } from "../src/ClientRegistry.jsx";

const usage = {
  method: "GET",
  path: "/users",
  location: "response",
  field: "id",
};
const catalog = {
  spec: { id: 2, version: "2.0" },
  endpoints: [
    {
      method: "GET",
      path: "/users",
      fields: [{ location: "response", field: "id" }],
    },
  ],
};
const client = {
  id: 3,
  name: "Mobile",
  owner_name: "Alex",
  owner_contact: "alex@example.test",
  field_usage: [usage],
};
let root;
const originalFetch = globalThis.fetch;
const text = () => JSON.stringify(root.toJSON());
async function mount(role = "owner") {
  await act(async () => {
    root = create(
      React.createElement(ClientRegistry, {
        project: { id: 7 },
        token: "token",
        role,
      }),
    );
  });
}
async function change(name, value) {
  await act(async () =>
    root.root.findByProps({ name }).props.onChange({ target: { value } }),
  );
}
const submit = () =>
  act(async () =>
    root.root.findByType("form").props.onSubmit({ preventDefault() {} }),
  );
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  root = null;
  globalThis.fetch = originalFetch;
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;
});

test("adds a client with selected usage and refreshes the registry", async () => {
  let saved;
  globalThis.fetch = async (url, options) => {
    assert.equal(options.headers.get("Authorization"), "Bearer token");
    if (url.endsWith("usage-options")) return Response.json(catalog);
    if (options.method === "POST") {
      saved = JSON.parse(options.body);
      return Response.json({ client: { id: 3, ...saved } }, { status: 201 });
    }
    return Response.json({ clients: saved ? [{ id: 3, ...saved }] : [] });
  };
  await mount();
  assert.match(text(), /No client apps yet/);
  for (const name of ["name", "owner_name", "owner_contact"])
    await change(name, client[name]);
  await change("endpoint", JSON.stringify(["GET", "/users"]));
  await act(async () =>
    root.root.findByProps({ type: "checkbox" }).props.onChange(),
  );
  await submit();
  assert.deepEqual(saved.field_usage, [usage]);
  assert.match(text(), /Saved Mobile/);
  assert.ok(root.root.findAllByProps({ className: "resource-meta" }).some(p => p.children.join("") === "1 registered usage entry"));
});

test("registry uses the plural for zero and multiple usage entries", async () => {
  const clients = [
    { ...client, field_usage: [] },
    { ...client, id: 4, field_usage: [usage, { ...usage, field: "name" }] },
  ];
  globalThis.fetch = async url => Response.json(url.endsWith("usage-options") ? catalog : { clients });
  await mount("viewer");
  const labels = root.root.findAllByProps({ className: "resource-meta" }).map(p => p.children.join(""));
  assert.ok(labels.includes("0 registered usage entries"));
  assert.ok(labels.includes("2 registered usage entries"));
});

test("editing preserves old usage unless explicitly removed and uses PUT", async () => {
  let saved;
  const old = { ...usage, field: "removedField" };
  globalThis.fetch = async (url, options) => {
    if (url.endsWith("usage-options")) return Response.json(catalog);
    if (options.method === "PUT") {
      assert.equal(url, "/api/projects/7/clients/3");
      saved = JSON.parse(options.body);
      return Response.json({ client: { id: 3, ...saved } });
    }
    return Response.json({ clients: [{ ...client, field_usage: [old] }] });
  };
  await mount();
  await act(async () =>
    root.root.findByProps({ "aria-label": "Edit Mobile" }).props.onClick(),
  );
  assert.match(text(), /Not in the latest spec/);
  await change("owner_name", "Sam");
  await submit();
  assert.equal(saved.owner_name, "Sam");
  assert.deepEqual(saved.field_usage, [old]);
  await act(async () =>
    root.root.findByProps({ "aria-label": "Edit Mobile" }).props.onClick(),
  );
  await act(async () =>
    root.root
      .findByProps({ "aria-label": "Remove GET /users response removedField" })
      .props.onClick(),
  );
  await submit();
  assert.deepEqual(saved.field_usage, []);
});

test("no spec is explained and save failures retain the draft", async () => {
  globalThis.fetch = async (url, options) => {
    if (url.endsWith("usage-options"))
      return Response.json({ spec: null, endpoints: [] });
    if (options.method === "POST")
      return Response.json({ error: "Unable to save" }, { status: 500 });
    return Response.json({ clients: [] });
  };
  await mount();
  assert.match(text(), /Upload a spec above/);
  for (const name of ["name", "owner_name", "owner_contact"])
    await change(name, client[name]);
  await submit();
  assert.match(text(), /Unable to save/);
  assert.equal(root.root.findByProps({ name: "name" }).props.value, "Mobile");
});

test("viewers can read clients but cannot edit or add them", async () => {
  globalThis.fetch = async (url) =>
    url.endsWith("usage-options")
      ? Response.json(catalog)
      : Response.json({ clients: [client] });
  await mount("viewer");
  assert.match(text(), /Mobile/);
  assert.equal(root.root.findAllByType("form").length, 0);
  assert.equal(root.root.findAllByProps({ "aria-label": "Edit Mobile" }).length, 0);
});

test("HAR suggestions can be reviewed and accepted into the client draft", async () => {
  const requestCatalog = {
    spec: { id: 2, version: "2.0" },
    endpoints: [{
      method: "POST",
      path: "/users",
      fields: [
        { location: "request", field: "email" },
        { location: "request", field: "name" },
        { location: "response", field: "id" },
      ],
    }],
  };
  const har = {
    log: {
      version: "1.2",
      entries: [{
        request: {
          method: "POST",
          url: "https://api.example.test/users",
          postData: { mimeType: "application/json", text: '{"name":"Sam","email":"private@example.test"}' },
        },
        response: { content: { text: '{"id":7}' } },
      }],
    },
  };
  let saved;
  globalThis.fetch = async (url, options) => {
    if (url.endsWith("usage-options")) return Response.json(requestCatalog);
    if (options.method === "POST") {
      saved = JSON.parse(options.body);
      return Response.json({ client: { id: 4, ...saved } }, { status: 201 });
    }
    return Response.json({ clients: [] });
  };
  await mount();
  const file = new File([JSON.stringify(har)], "requests.har", { type: "application/json" });
  await act(async () => root.root.findByProps({ name: "har" }).props.onChange({
    target: { files: [file], value: "requests.har" },
  }));
  assert.match(text(), /1 matching request\. Skipped 0 unmatched entries/);
  assert.match(text(), /request.*email/);
  assert.match(text(), /POST.*\/users.*request.*name/);
  assert.doesNotMatch(text(), /response · id/);
  const checkboxes = root.root.findAllByType("input")
    .filter((input) => input.props.type === "checkbox");
  await act(async () => checkboxes[0].props.onChange());
  assert.equal(checkboxes[0].props.checked, false);
  const acceptButton = root.root.findAllByType("button")
    .find((button) => button.children.includes("Accept selected suggestions"));
  await act(async () => acceptButton.props.onClick());
  assert.match(text(), /POST.*\/users.*request.*name/);
  assert.doesNotMatch(text(), /request.*email/);
  for (const [name, value] of [
    ["name", "Mobile"],
    ["owner_name", "Sam"],
    ["owner_contact", "sam@example.test"],
  ]) await change(name, value);
  await submit();
  assert.deepEqual(saved.field_usage, [
    { method: "POST", path: "/users", location: "request", field: "name" },
  ]);
});

test('client fields provide hints and inline errors that clear when corrected', async () => {
  let posts = 0;
  globalThis.fetch = async (url, options) => {
    if (options.method === 'POST') posts++;
    return Response.json(url.endsWith('usage-options') ? catalog : { clients: [] });
  };
  await mount();
  await submit();
  assert.equal(posts, 0);
  for (const name of ['name', 'owner_name', 'owner_contact']) {
    const input = root.root.findAllByType('input').find(node => node.props.name === name);
    assert.ok(input.props.placeholder);
    assert.ok(input.props.autoComplete);
    assert.equal(input.props['aria-invalid'], true);
    const ids = input.props['aria-describedby'].split(' ');
    assert.equal(ids.length, 2);
    assert.equal(root.root.findByProps({ id: ids[1] }).props.role, 'alert');
  }
  await change('owner_contact', '#mobile-team');
  const contact = root.root.findAllByType('input').find(node => node.props.name === 'owner_contact');
  assert.equal(contact.props.type, 'text');
  assert.equal(contact.props['aria-invalid'], false);
  assert.match(text(), /chat handle/);
  assert.match(text(), /Enter app name/);
});

test("the same field can be selected for two distinct response variants", async () => {
  const scopedFields = ["200", "404"].map(status => ({
    location: "response", field: "id", status, mediaType: "application/json",
  }));
  let saved;
  globalThis.fetch = async (url, options) => {
    if (url.endsWith("usage-options"))
      return Response.json({ ...catalog, endpoints: [{ ...catalog.endpoints[0], scopedFields }] });
    if (options.method === "POST") saved = JSON.parse(options.body);
    return Response.json({ clients: [] });
  };
  await mount();
  for (const name of ["name", "owner_name", "owner_contact"]) await change(name, client[name]);
  await change("endpoint", JSON.stringify(["GET", "/users"]));
  for (const checkbox of root.root.findAllByProps({type:"checkbox"}).slice(1)) {
    await act(async () => checkbox.props.onChange());
  }
  await submit();
  assert.deepEqual(saved.field_usage, scopedFields.map(row => ({ ...usage, ...row })));
});

for (const [savedStatus, specStatus] of [["2XX", "200"], ["200", "2XX"]]) {
  test(`editing keeps ${savedStatus} usage available for a ${specStatus} response without broadening it`, async () => {
    const json = "application/json";
    const scopedFields = [
      { location: "response", field: "id", status: specStatus, mediaType: json },
      { location: "response", field: "name", status: "404", mediaType: json },
    ];
    const rows = [
      { ...usage, status: savedStatus, mediaType: json },
      { ...usage, status: savedStatus },
      { ...usage, mediaType: json },
      { ...usage, status: specStatus, mediaType: json },
      { ...usage, status: "404", mediaType: json },
      { ...usage, status: savedStatus, mediaType: "application/xml" },
    ];
    let saved;
    globalThis.fetch = async (url, options) => {
      if (url.endsWith("usage-options"))
        return Response.json({ ...catalog, endpoints: [{ ...catalog.endpoints[0], scopedFields }] });
      if (options.method === "PUT") {
        saved = JSON.parse(options.body);
        return Response.json({ client: { id: 3, ...saved } });
      }
      return Response.json({ clients: [{ ...client, field_usage: rows }] });
    };
    await mount();
    await act(async () => root.root.findByProps({ "aria-label": "Edit Mobile" }).props.onClick());
    const items = root.root.findAllByType("li").filter(item =>
      item.findAllByType("button").some(button => button.props["aria-label"]?.startsWith("Remove GET")));
    const missing = items.map(item => item.findAllByType("small").some(note => note.children.join("").includes("Not in the latest spec")));
    assert.deepEqual(missing, [false, false, false, false, true, true]);
    await submit();
    assert.deepEqual(saved.field_usage, rows);
  });
}
