import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import { build } from "vite";

const root = resolve(import.meta.dirname, "..");

// Build only the request helper so these tests exercise Vite's actual substitution.
async function buildApi(value) {
  const previous = process.env.VITE_API_URL;
  process.env.VITE_API_URL = value;
  try {
    const [result] = await build({
      root,
      logLevel: "silent",
      build: {
        write: false,
        lib: { entry: resolve(root, "src/api.js"), formats: ["es"] },
      },
    });
    return import(`data:text/javascript,${encodeURIComponent(result.output[0].code)}`);
  } finally {
    if (previous === undefined) delete process.env.VITE_API_URL;
    else process.env.VITE_API_URL = previous;
  }
}

for (const [value, expected] of [
  ["", "/api/projects"],
  ["https://api.example.test///", "https://api.example.test/api/projects"],
  ["http://localhost:3000/team/", "http://localhost:3000/team/api/projects"],
]) {
  test(`built client requests ${expected}`, async (t) => {
    const { apiRequest, checkHealth } = await buildApi(value);
    const fetch = t.mock.method(globalThis, "fetch", async () =>
      Response.json({ status: "ok", database: "connected" }));
    await apiRequest("/projects");
    assert.equal(fetch.mock.calls[0].arguments[0], expected);
    assert.equal(await checkHealth(), true);
    assert.equal(fetch.mock.calls[1].arguments[0], expected.replace("/api/projects", "/health"));
  });
}

test("invalid API prefixes fail the build", async () => {
  for (const value of [
    "/relative", "//example.test", "ftp://example.test", "https://",
    "https://user@example.test", "https://example.test?x=1", "https://example.test#part",
  ]) {
    await assert.rejects(buildApi(value), /VITE_API_URL/, value);
  }
});
