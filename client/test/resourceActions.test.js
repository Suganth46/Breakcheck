import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import React, { act } from "react";
import { create } from "react-test-renderer";
import { ResourceActions } from "../src/ResourceActions.jsx";
let root;
const originalFetch = globalThis.fetch;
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
async function mount(extra = {}) {
  await act(async () => {
    root = create(
      React.createElement(ResourceActions, {
        kind: "project",
        value: "Payments",
        path: "/projects/7",
        field: "name",
        token: "token",
        onChanged() {},
        onDeleted() {},
        deleteMessage: "Related records will be deleted.",
        ...extra,
      }),
    );
  });
}
async function click(label) {
  await act(async () =>
    root.root.findByProps({ "aria-label": label }).props.onClick(),
  );
}

test("canceling deletion sends no request", async () => {
  globalThis.window = {
    confirm: (message) => {
      assert.match(message, /cannot be undone/);
      return false;
    },
  };
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
  };
  await mount();
  await click("Delete project Payments");
  assert.equal(calls, 0);
});

test("confirmed deletion sends DELETE and notifies the parent", async () => {
  globalThis.window = { confirm: () => true };
  let deleted = false;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "/api/projects/7");
    assert.equal(options.method, "DELETE");
    assert.equal(options.headers.get("Authorization"), "Bearer token");
    return new Response(null, { status: 204 });
  };
  await mount({
    onDeleted: () => {
      deleted = true;
    },
  });
  await click("Delete project Payments");
  assert.equal(deleted, true);
});

test("actions start in a named disclosure and failed deletion preserves the resource", async () => {
  globalThis.window = { confirm: () => true };
  globalThis.fetch = async () => Response.json({ error: "Could not delete project" }, { status: 500 });
  let deleted = false;
  await mount({ onDeleted: () => { deleted = true; } });
  assert.equal(root.root.findByType("summary").props["aria-label"], "Actions for project Payments");
  assert.notEqual(root.root.findByType("details").props.open, true);
  await click("Delete project Payments");
  assert.equal(deleted, false);
  assert.match(JSON.stringify(root.toJSON()), /Could not delete project/);
  assert.equal(root.root.findByProps({ "aria-label": "Delete project Payments" }).props.disabled, false);
});

test("rename waits for confirmation then sends the trimmed label", async () => {
  let confirmed = false;
  globalThis.window = { confirm: () => confirmed };
  let calls = 0;
  let changed = false;
  globalThis.fetch = async (url, options) => {
    calls++;
    assert.equal(options.method, "PATCH");
    assert.deepEqual(JSON.parse(options.body), { name: "Billing" });
    return Response.json({ project: { name: "Billing" } });
  };
  await mount({
    onChanged: () => {
      changed = true;
    },
  });
  await click("Rename project Payments");
  await act(async () =>
    root.root
      .findByType("input")
      .props.onChange({ target: { value: " Billing " } }),
  );
  const submit = () =>
    act(async () =>
      root.root.findByType("form").props.onSubmit({ preventDefault() {} }),
    );
  await submit();
  assert.equal(calls, 0);
  confirmed = true;
  await submit();
  assert.equal(calls, 1);
  assert.equal(changed, true);
});

test("failed version rename preserves its input and shows the conflict", async () => {
  globalThis.window = { confirm: () => true };
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "/api/projects/7/specs/9");
    assert.deepEqual(JSON.parse(options.body), { version: "v2" });
    return Response.json(
      { error: "Version already exists in this project" },
      { status: 409 },
    );
  };
  await mount({
    kind: "version",
    value: "v1",
    field: "version",
    path: "/projects/7/specs/9",
  });
  await click("Rename version v1");
  await act(async () =>
    root.root.findByType("input").props.onChange({ target: { value: "v2" } }),
  );
  await act(async () =>
    root.root.findByType("form").props.onSubmit({ preventDefault() {} }),
  );
  assert.equal(root.root.findByType("input").props.value, "v2");
  assert.match(JSON.stringify(root.toJSON()), /already exists/);
});
