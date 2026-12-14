import assert from "node:assert/strict";
import { test } from "node:test";
import { resolve } from "node:path";
import { build } from "vite";

test("Vite bundles Inter locally without external CSS requests", async () => {
  const root = resolve(import.meta.dirname, "..");
  const { output } = await build({
    root,
    logLevel: "silent",
    build: { write: false, rolldownOptions: { input: resolve(root, "src/styles.css") } },
  });
  const css = output.find((file) => file.fileName.endsWith(".css")).source;
  const font = output.find((file) => file.fileName.endsWith(".woff2"));

  assert.ok(font, "Expected a bundled WOFF2 font");
  assert.ok(css.includes(font.fileName));
  assert.match(css, /font-family:\s*["']?Inter Variable["']?,\s*system-ui/);
  assert.doesNotMatch(css, /@import|url\(\s*["']?(?:https?:)?\/\//i);
});
