import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import React, { act } from "react";
import { create } from "react-test-renderer";
import { ApiKeys } from "../src/ApiKeys.jsx";
const metadata = {
  id: 3,
  label: "CI",
  created_at: "2026-12-02T00:00:00Z",
  revoked_at: null,
  last_used_at: null,
};
const secret = "bc_" + "a".repeat(64);
let root;
const originalFetch = globalThis.fetch;
const text = () => JSON.stringify(root.toJSON());
async function mount() {
  await act(async () => {
    root = create(
      React.createElement(ApiKeys, { project: { id: 7 }, token: "token" }),
    );
  });
}
const button = (name) =>
  root.root
    .findAllByType("button")
    .find((item) => item.children.includes(name));
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  root = null;
  globalThis.fetch = originalFetch;
  delete globalThis.window;
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;
});

test("creation displays the key once and metadata refresh cannot reveal it again", async () => {
  let saved = false;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "/api/projects/7/keys");
    assert.equal(options.headers.get("Authorization"), "Bearer token");
    if (options.method === "POST") {
      assert.deepEqual(JSON.parse(options.body), { label: "CI" });
      saved = true;
      return Response.json({ ...metadata, key: secret }, { status: 201 });
    }
    return Response.json({ keys: saved ? [metadata] : [] });
  };
  await mount();
  assert.match(text(), /No API keys yet/);
  await act(async () =>
    root.root
      .findByProps({ name: "label" })
      .props.onChange({ target: { value: " CI " } }),
  );
  await act(async () =>
    root.root.findByType("form").props.onSubmit({ preventDefault() {} }),
  );
  assert.ok(text().includes(secret));
  assert.equal(root.root.findAllByType("form").length, 0);
  await act(async () => button("I saved the key").props.onClick());
  assert.ok(!text().includes(secret));
  await act(async () => button("Refresh keys").props.onClick());
  assert.ok(!text().includes(secret));
  await act(async () => root.unmount());
  await mount();
  assert.ok(!text().includes(secret));
  assert.match(text(), /Active/);
});

test("revoking requires confirmation, uses the ID and refreshes revoked metadata", async () => {
  let revoked = false;
  let approved = false;
  globalThis.window = { confirm: () => approved };
  globalThis.fetch = async (url, options) => {
    if (options.method === "DELETE") {
      assert.deepEqual(JSON.parse(options.body), { key_id: 3 });
      revoked = true;
      return new Response(null, { status: 204 });
    }
    return Response.json({
      keys: [{ ...metadata, revoked_at: revoked ? metadata.created_at : null }],
    });
  };
  await mount();
  await act(async () => button("Revoke").props.onClick());
  assert.equal(revoked, false);
  approved = true;
  await act(async () => button("Revoke").props.onClick());
  assert.equal(revoked, true);
  assert.match(text(), /Revoked/);
  assert.equal(button("Revoke"), undefined);
});

test("list errors offer retry and the setup link is available", async () => {
  globalThis.fetch = async () => {
    throw new Error("offline");
  };
  await mount();
  assert.match(text(), /Could not reach/);
  assert.equal(
    root.root.findByType("a").props.href,
    "https://github.com/Suganth46/Breakcheck/blob/main/docs/CI.md",
  );
  globalThis.fetch = async () => Response.json({ keys: [metadata] });
  await act(async () => button("Try again").props.onClick());
  assert.match(text(), /Never/);
});

test("failed revocation leaves the active key visible", async () => {
  globalThis.window = { confirm: () => true };
  globalThis.fetch = async (url, options) =>
    options.method === "DELETE"
      ? Response.json({ error: "Unable to revoke" }, { status: 500 })
      : Response.json({ keys: [metadata] });
  await mount();
  await act(async () => button("Revoke").props.onClick());
  assert.match(text(), /Unable to revoke/);
  assert.ok(button("Revoke"));
});
