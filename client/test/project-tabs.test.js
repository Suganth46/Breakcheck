import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import React, { act } from "react";
import { create } from "react-test-renderer";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { ProjectDetails } from "../src/Projects.jsx";

const project = { id: 7, name: "Payments API", baseline_spec_id: null };
const originalFetch = globalThis.fetch;
let root, location, navigate, requests;

function LocationProbe() {
  location = useLocation();
  navigate = useNavigate();
  return null;
}

async function mount(search = "", role = "owner", state = null) {
  await act(async () => {
    root = create(React.createElement(MemoryRouter, {
      initialEntries: [{ pathname: "/projects/7", search, state }],
    },
    React.createElement(LocationProbe),
    React.createElement(ProjectDetails, { project, role, token: "test-token" })));
  });
}

const tabs = () => root.root.findAll(node => node.type === "a" && node.props.role === "tab");
const activePanels = () => root.root.findAll(node =>
  node.type === "section" && node.props.role === "tabpanel" && !node.props.hidden);
const selected = () => tabs().find(tab => tab.props["aria-selected"]).children[0];

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  requests = [];
  globalThis.fetch = async url => {
    requests.push(url);
    if (url.endsWith("/usage-options")) return Response.json({ spec: null, endpoints: [] });
    const collection = url.split("/").at(-1);
    assert.ok(["specs", "clients", "comparisons", "members", "keys"].includes(collection));
    return Response.json({ [collection]: [] });
  };
});

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  root = null;
  globalThis.fetch = originalFetch;
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;
});

test("project defaults to Versions and only loads its content", async () => {
  await mount();
  assert.equal(selected(), "Versions");
  assert.deepEqual(tabs().map(tab => tab.children[0]), ["Versions", "Compare", "Clients", "Team", "CI"]);
  assert.deepEqual(requests, ["/api/projects/7/specs"]);
  assert.equal(activePanels().length, 1);
  for (const tab of tabs()) {
    const panel = root.root.findByProps({ id: tab.props["aria-controls"] });
    assert.equal(panel.props["aria-labelledby"], tab.props.id);
    assert.equal(panel.props.hidden, !tab.props["aria-selected"]);
    assert.equal(tab.props.tabIndex, tab.props["aria-selected"] ? 0 : -1);
  }
});

for (const [id, label, resources] of [
  ["compare", "Compare", ["specs", "comparisons"]],
  ["clients", "Clients", ["clients", "clients/usage-options"]],
  ["team", "Team", ["members"]],
  ["ci", "CI", ["keys"]],
]) {
  test(`direct ${id} link loads only that tab`, async () => {
    await mount(`?tab=${id}`);
    assert.equal(selected(), label);
    assert.equal(activePanels().length, 1);
    assert.deepEqual(requests.sort(), resources.map(path => `/api/projects/7/${path}`).sort());
  });
}

for (const role of ["editor", "viewer"]) {
  for (const requested of ["team", "ci", "unknown"]) {
    test(`${role} cannot open ${requested} and its URL falls back to Versions`, async () => {
      await mount(`?tab=${requested}&keep=value`, role);
      assert.deepEqual(tabs().map(tab => tab.children[0]), ["Versions", "Compare", "Clients"]);
      assert.equal(selected(), "Versions");
      assert.equal(location.search, "?tab=versions&keep=value");
      assert.deepEqual(requests, ["/api/projects/7/specs"]);
    });
  }
}

test("tab links preserve query parameters, drafts and browser history", async () => {
  await mount("?tab=clients&keep=value");
  await act(async () => root.root.findByProps({ name: "name" })
    .props.onChange({ target: { value: "Unsaved mobile app" } }));
  const compare = tabs().find(tab => tab.children[0] === "Compare");
  assert.equal(compare.props.href, "/projects/7?tab=compare&keep=value");
  await act(async () => navigate(compare.props.href));
  assert.equal(selected(), "Compare");
  assert.equal(activePanels().length, 1);
  await act(async () => navigate(-1));
  assert.equal(selected(), "Clients");
  assert.equal(root.root.findByProps({ name: "name" }).props.value, "Unsaved mobile app");
  await act(async () => navigate(1));
  assert.equal(selected(), "Compare");
});

test("demo navigation opens only a comparison returned by the project history", async () => {
  const result = { summary: { breaking: 1, safe: 1 }, changes: [], impact: { affected_clients: 1 } };
  globalThis.fetch = async url => url.endsWith("/comparisons")
    ? Response.json({ comparisons: [
      { id: 8, from_version: "2.0.0", to_version: "3.0.0", result },
      { id: 7, from_version: "1.0.0", to_version: "2.0.0", result },
    ] })
    : Response.json({ specs: [] });
  await mount("?tab=compare", "owner", { reportId: 7 });
  const history = root.root.findAllByProps({ className: "history-button" });
  assert.deepEqual(history.map(button => button.props["aria-pressed"]), [false, true]);
  assert.equal(root.root.findByProps({ id: "report-heading" }).children.join(""), "1.0.0 to 2.0.0");
});
