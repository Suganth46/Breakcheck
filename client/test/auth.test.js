import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import React, { act } from "react";
import { create } from "react-test-renderer";
import { AuthProvider, useAuth } from "../src/AuthContext.jsx";
import { apiRequest } from "../src/api.js";

let root;
let auth;
let storage;
const originalFetch = globalThis.fetch;
const token = `header.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url")}.signature`;
const session = { token, user: { name: "Alex", email: "alex@example.test" } };
function Probe() {
  auth = useAuth();
  return null;
}
async function mount() {
  const request = globalThis.fetch;
  globalThis.fetch = async (url, options) => url === "/api/health"
    ? Response.json({ status: "ok", database: "connected" })
    : request(url, options);
  await act(async () => {
    root = create(
      React.createElement(AuthProvider, null, React.createElement(Probe)),
    );
  });
}
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.window = new EventTarget();
  storage = new Map();
  globalThis.sessionStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  };
  globalThis.fetch = async () => Response.json({ projects: [] });
});
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  root = null;
  globalThis.fetch = originalFetch;
  delete globalThis.window;
  delete globalThis.sessionStorage;
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;
});

test("sign in sends the JWT, persists the session, and sign out clears it", async () => {
  let authorization;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "/api/projects");
    authorization = options.headers.get("Authorization");
    return Response.json({ projects: [] });
  };
  await mount();
  assert.equal(auth.session, null);
  await act(async () => auth.signIn(session));
  assert.equal(authorization, `Bearer ${token}`);
  assert.equal(auth.checking, false);
  assert.equal(JSON.parse(storage.get("breakcheck.session")).token, token);
  await act(async () => auth.signOut());
  assert.equal(auth.session, null);
  assert.equal(storage.size, 0);
});

test("restores a valid stored session and rejects expired or malformed storage", async () => {
  storage.set("breakcheck.session", JSON.stringify(session));
  await mount();
  assert.equal(auth.session.token, token);
  await act(async () => root.unmount());
  storage.set(
    "breakcheck.session",
    JSON.stringify({ ...session, token: "bad-token" }),
  );
  await mount();
  assert.equal(auth.session, null);
  assert.equal(storage.size, 0);
  assert.throws(
    () => auth.signIn({ ...session, token: "bad-token" }),
    /Invalid login response/,
  );
});

test("a server 401 clears a stored session", async () => {
  storage.set("breakcheck.session", JSON.stringify(session));
  globalThis.fetch = async () =>
    Response.json({ error: "Invalid token" }, { status: 401 });
  await mount();
  assert.equal(auth.session, null);
  assert.equal(storage.size, 0);
});

test("a network failure preserves the session and allows retry", async () => {
  storage.set("breakcheck.session", JSON.stringify(session));
  globalThis.fetch = async () => {
    throw new TypeError("offline");
  };
  await mount();
  assert.match(auth.error, /Could not reach/);
  assert.equal(auth.session.token, token);
  globalThis.fetch = async () => Response.json({ projects: [] });
  await act(async () => auth.retry());
  assert.equal(auth.error, "");
  assert.equal(auth.checking, false);
});

test("API helper serializes registration and shows server validation errors", async () => {
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "/api/auth/register");
    assert.equal(options.headers.get("Content-Type"), "application/json");
    assert.equal(options.headers.has("Authorization"), false);
    assert.deepEqual(JSON.parse(options.body), { email: "bad" });
    return Response.json({ error: "Invalid email" }, { status: 400 });
  };
  await assert.rejects(
    apiRequest("/auth/register", { method: "POST", body: { email: "bad" } }),
    /Invalid email/,
  );
});

test("expired tokens cannot restore or create a session", async () => {
  const expired = `header.${Buffer.from(JSON.stringify({ exp: 1 })).toString("base64url")}.signature`;
  storage.set(
    "breakcheck.session",
    JSON.stringify({ ...session, token: expired }),
  );
  await mount();
  assert.equal(auth.session, null);
  assert.equal(storage.size, 0);
  assert.throws(
    () => auth.signIn({ ...session, token: expired }),
    /Invalid login response/,
  );
});

test('renewal replaces the token without putting the workspace back into loading state', async () => {
  const newer = `header.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 7200 })).toString('base64url')}.signature`;
  storage.set('breakcheck.session', JSON.stringify(session));
  await mount();
  globalThis.fetch = async (url, options) => {
    assert.equal(url, '/api/auth/refresh');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.get('Authorization'), `Bearer ${token}`);
    return Response.json({ ...session, token: newer });
  };
  await act(async () => auth.renew());
  assert.equal(auth.session.token, newer);
  assert.equal(auth.checking, false);
  assert.equal(auth.sessionWarning, '');
});

test('renewal failure warns without discarding the existing session', async () => {
  storage.set('breakcheck.session', JSON.stringify(session));
  await mount();
  globalThis.fetch = async () => { throw new Error('offline'); };
  await act(async () => auth.renew());
  assert.equal(auth.session.token, token);
  assert.match(auth.sessionWarning, /Save your work/);
});

test('warning appears before expiry and active sessions renew automatically', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  storage.set('breakcheck.session', JSON.stringify(session));
  await mount();
  await act(async () => t.mock.timers.tick(50 * 60000));
  window.dispatchEvent(new Event('keydown'));
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error('offline'); };
  await act(async () => t.mock.timers.tick(6 * 60000));
  assert.equal(calls, 1);
  assert.match(auth.sessionWarning, /Save your work/);
  assert.ok(auth.session);
});
