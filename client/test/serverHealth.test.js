import assert from "node:assert/strict";
import { test } from "node:test";
import React, { act } from "react";
import { create } from "react-test-renderer";
import { MemoryRouter } from "react-router-dom";
import App from "../src/App.jsx";
import { AuthProvider } from "../src/AuthContext.jsx";

const healthy = () => Response.json({ status: "ok", database: "connected" });
const waking = "The demo server is waking up, this can take up to a minute";

async function openPage(t, fetch, path = "/login", session = null) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.window = new EventTarget();
  globalThis.sessionStorage = { getItem: () => JSON.stringify(session), removeItem() {} };
  t.mock.method(globalThis, "fetch", fetch);
  let root;
  t.after(async () => {
    await act(async () => root?.unmount());
    delete globalThis.window;
    delete globalThis.sessionStorage;
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });
  await act(async () => {
    root = create(React.createElement(MemoryRouter, { initialEntries: [path] },
      React.createElement(AuthProvider, null, React.createElement(App))));
  });
  return {
    root,
    text: () => JSON.stringify(root.toJSON()),
    tick: ms => act(async () => t.mock.timers.tick(ms)),
    submit: () => root.root.findByProps({ className: "primary" }),
  };
}

test("login starts a single health check and only shows progress when slow", async t => {
  let resolve;
  const calls = [];
  const page = await openPage(t, (url, options) => {
    calls.push([url, options.method ?? "GET"]);
    return new Promise(done => { resolve = done; });
  });
  assert.equal(page.submit().props.disabled, true);
  await page.tick(1999);
  assert.ok(!page.text().includes(waking));
  await page.tick(1);
  assert.ok(page.text().includes(waking));
  await act(async () => page.root.root.findByType("form").props.onSubmit({ preventDefault() {} }));
  assert.deepEqual(calls, [["/health", "GET"]]);
  await act(async () => resolve(healthy()));
  assert.equal(page.submit().props.disabled, false);
  await page.tick(80_000);
  assert.ok(!page.text().includes(waking));
  assert.doesNotMatch(page.text(), /unavailable/);
  assert.equal(calls.length, 1);
});

test("registration waits through transient failures with increasing delays", async t => {
  let calls = 0;
  const page = await openPage(t, async () => {
    calls++;
    if (calls === 1) throw new TypeError("network");
    if (calls === 2) return new Response("starting", { status: 503 });
    if (calls === 3) return new Response("<html>Starting</html>");
    return healthy();
  }, "/register");
  for (const [i, delay] of [1000, 2000, 4000].entries()) {
    await page.tick(delay - 1);
    assert.equal(calls, i + 1);
    assert.equal(page.submit().props.disabled, true);
    assert.doesNotMatch(page.text(), /unavailable/);
    await page.tick(1);
  }
  assert.equal(calls, 4);
  assert.equal(page.submit().props.disabled, false);
});

test("an unavailable server stops retrying and offers a fresh manual check", async t => {
  let online = false;
  let calls = 0;
  const page = await openPage(t, async () => {
    calls++;
    return online ? healthy() : Response.json({ status: "error", database: "disconnected" });
  });
  await page.tick(3000);
  assert.ok(page.text().includes(waking));
  await page.tick(72_000);
  assert.match(page.root.root.findByProps({ role: "alert" }).children[0], /unavailable/);
  assert.equal(page.submit().props.disabled, true);
  const attempts = calls;
  await page.tick(30_000);
  assert.equal(calls, attempts);
  online = true;
  await act(async () => page.root.root.findByProps({ children: "Try again" }).props.onClick());
  assert.equal(calls, attempts + 1);
  assert.equal(page.submit().props.disabled, false);
  assert.doesNotMatch(page.text(), /unavailable/);
});

test("a stalled request times out and unmount cancels the next probe", async t => {
  const signals = [];
  const page = await openPage(t, (url, { signal }) => new Promise((resolve, reject) => {
    signals.push(signal);
    signal.addEventListener("abort", () => reject(signal.reason));
  }));
  await page.tick(12_000);
  assert.equal(signals[0].aborted, true);
  await page.tick(1000);
  assert.equal(signals.length, 2);
  await act(async () => page.root.unmount());
  assert.equal(signals[1].aborted, true);
  await page.tick(80_000);
  assert.equal(signals.length, 2);
});

test("a restored session waits for the server before loading projects", async t => {
  const claims = Buffer.from(JSON.stringify({ exp: Date.now() / 1000 + 3600 })).toString("base64url");
  const session = { token: `header.${claims}.signature`, user: { email: "demo@example.test" } };
  const calls = [];
  let resolve;
  const page = await openPage(t, async url => {
    calls.push(url);
    if (url === "/health") return new Promise(done => { resolve = done; });
    return Response.json({ projects: [] });
  }, "/", session);
  await page.tick(3000);
  assert.ok(page.text().includes(waking));
  assert.deepEqual(calls, ["/health"]);
  await act(async () => resolve(healthy()));
  assert.equal(calls[1], "/api/projects");
  assert.match(page.text(), /No projects yet/);
});
