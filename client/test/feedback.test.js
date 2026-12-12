import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { act, createElement as h } from "react";
import { create } from "react-test-renderer";
import { ToastProvider } from "../src/Feedback.jsx";
import { ThemeProvider, ThemePicker } from "../src/Theme.jsx";
import { ApiKeys } from "../src/ApiKeys.jsx";
import { Comparisons } from "../src/Comparisons.jsx";
import { ResourceActions } from "../src/ResourceActions.jsx";

let root;
const originalFetch = globalThis.fetch;
const props = { project: { id: 7 }, token: "test-token", role: "owner" };
const toast = () => root.root.findByProps({ className: "toast-region" });
const submit = () => root.root.findByType("form").props.onSubmit({ preventDefault() {} });
async function mount(component, options = props) {
  await act(async () => {
    root = create(h(ToastProvider, null, h(component, options)));
  });
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  root = null;
  globalThis.fetch = originalFetch;
  delete globalThis.window;
  delete globalThis.document;
  delete globalThis.localStorage;
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;
});

test("a toast appears only after a successful delete and can be dismissed", async () => {
  let confirmed = false;
  globalThis.window = { confirm: () => confirmed };
  let requests = 0;
  globalThis.fetch = async () => ++requests === 1
    ? Response.json({ error: "Delete failed" }, { status: 409 })
    : new Response(null, { status: 204 });
  await mount(ResourceActions, {
    kind: "version", path: "/projects/7/specs/1", value: "v1", onDeleted() {},
  });
  const remove = () => act(async () =>
    root.root.findByProps({ "aria-label": "Delete version v1" }).props.onClick());
  await remove();
  assert.equal(requests, 0);
  assert.equal(toast().children.length, 0);
  confirmed = true;
  await remove();
  assert.equal(toast().children.length, 0);
  await remove();
  assert.equal(toast().props.role, "status");
  assert.equal(toast().findAllByType("span")[1].children[0], "Version deleted.");
  await act(async () => toast().findByType("button").props.onClick());
  assert.equal(toast().children.length, 0);
});

test("copy restarts the toast timer, keeps secrets out of notifications and handles denial", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const key = "test-only-key";
  globalThis.fetch = async (_, options) => options.method === "POST"
    ? Response.json({ id: 1, key }) : Response.json({ keys: [] });
  const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  t.after(() => {
    if (original) Object.defineProperty(navigator, "clipboard", original);
    else delete navigator.clipboard;
  });
  let denied = false;
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
    async writeText(value) {
      assert.equal(value, key);
      if (denied) throw new Error("Permission denied");
    },
  } });
  await mount(ApiKeys);
  await act(submit);
  const copy = () => act(async () =>
    root.root.findAllByType("button").find(button => button.children.includes("Copy key")).props.onClick());
  assert.equal(toast().findAllByType("span")[1].children[0], "API key created.");
  await act(async () => t.mock.timers.tick(4000));
  await copy();
  await act(async () => t.mock.timers.tick(2000));
  assert.equal(toast().findAllByType("span")[1].children[0], "API key copied.");
  await act(async () => t.mock.timers.tick(3000));
  assert.equal(toast().children.length, 0);
  await copy();
  denied = true;
  await copy();
  assert.equal(toast().children.length, 0);
  assert.match(root.root.findByProps({ role: "alert" }).children.join(""), /Clipboard unavailable/);
});

test("pending lists and report have loading placeholders that clear after a failed comparison", async () => {
  let resolveSpecs, resolveReport;
  globalThis.fetch = async (url, options) => {
    if (url.endsWith("/specs")) return new Promise(resolve => { resolveSpecs = resolve; });
    if (options.method === "POST") return new Promise(resolve => { resolveReport = resolve; });
    return Response.json({ comparisons: [] });
  };
  await mount(Comparisons);
  assert.equal(root.root.findByProps({ className: "skeleton-list" }).props["aria-hidden"], "true");
  await act(async () => resolveSpecs(Response.json({ specs: [{ id: 1 }, { id: 2 }] })));
  assert.equal(root.root.findAllByProps({ className: "skeleton-list" }).length, 0);
  await act(async () => {
    root.root.findByProps({ name: "from" }).props.onChange({ target: { value: "1" } });
    root.root.findByProps({ name: "to" }).props.onChange({ target: { value: "2" } });
  });
  let pending;
  await act(async () => { pending = submit(); });
  assert.ok(root.root.findByProps({ className: "skeleton-report" }));
  await act(async () => {
    resolveReport(Response.json({ error: "Comparison failed" }, { status: 400 }));
    await pending;
  });
  assert.equal(root.root.findAllByProps({ className: "skeleton-report" }).length, 0);
  assert.equal(toast().children.length, 0);
  assert.ok(root.root.findByProps({ role: "alert" }));
});

test("system theme follows live changes until overridden and can be restored", async () => {
  const media = Object.assign(new EventTarget(), { matches: true });
  globalThis.window = { matchMedia: () => media };
  const dataset = {};
  globalThis.document = { documentElement: { dataset } };
  const storage = new Map();
  globalThis.localStorage = {
    getItem: key => storage.get(key),
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  };
  const render = () => act(async () => { root = create(h(ThemeProvider, null, h(ThemePicker))); });
  const select = value => act(async () =>
    root.root.findByType("select").props.onChange({ target: { value } }));
  await render();
  assert.equal(dataset.theme, "dark");
  media.matches = false;
  media.dispatchEvent(new Event("change"));
  assert.equal(dataset.theme, "light");
  await select("dark");
  await act(async () => root.unmount());
  await render();
  assert.equal(dataset.theme, "dark");
  media.dispatchEvent(new Event("change"));
  assert.equal(dataset.theme, "dark");
  await select("system");
  assert.equal(dataset.theme, "light");
  assert.equal(storage.size, 0);
});
