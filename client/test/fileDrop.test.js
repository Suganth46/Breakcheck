import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import React, { act } from "react";
import { create } from "react-test-renderer";
import { FileDrop } from "../src/FileDrop.jsx";
import { validateSpecFile } from "../src/specUpload.js";
import { readHarFile } from "../src/harUsage.js";
import { maxFileBytes } from "../src/uploadFiles.js";

let root;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  root = null;
});
const spec = '{"openapi":"3.0.3","paths":{}}';
const file = (content = spec, name = "api.json") => new File([content], name);
const text = () => JSON.stringify(root.toJSON());
async function mount(extra = {}) {
  await act(async () => {
    root = create(React.createElement(FileDrop, {
      inputName: "spec", label: "OpenAPI file", accept: ".json,.yaml,.yml",
      validate: validateSpecFile, onSelected() {}, ...extra,
    }));
  });
}
const select = files => act(async () => root.root.findByType("input").props.onChange({
  target: { files, value: "" },
}));

test("picking and dropping files shows metadata and early validation without a request", async () => {
  const selections = [];
  await mount({ onSelected: value => selections.push(value) });
  const valid = file();
  await select([valid]);
  assert.match(text(), /api.json/);
  assert.match(text(), /bytes/);
  assert.match(text(), /File checked/);
  assert.equal(selections.at(-1), valid);
  await act(async () => root.root.findByProps({ role: "group" }).props.onDrop({
    preventDefault() {}, dataTransfer: { files: [file("{bad", "broken.json")] },
  }));
  assert.match(text(), /Could not read valid JSON/);
  assert.equal(selections.at(-1), null);
  assert.equal(root.root.findByType("input").props["aria-invalid"], true);
});

test("rejects multiple files and ignores disabled drops", async () => {
  const selections = [];
  await mount({ onSelected: value => selections.push(value) });
  await select([file(), file()]);
  assert.match(text(), /one file at a time/);
  assert.deepEqual(selections, [null]);
  await act(async () => root.update(React.createElement(FileDrop, {
    inputName: "spec", label: "OpenAPI file", disabled: true,
    validate: validateSpecFile, onSelected: value => selections.push(value),
  })));
  await act(async () => root.root.findByProps({ role: "group" }).props.onDrop({
    preventDefault() {}, dataTransfer: { files: [file()] },
  }));
  assert.deepEqual(selections, [null]);
});

test("a slow file read cannot overwrite a newer file or survive unmount", async () => {
  let finish;
  const selections = [];
  const slow = { name: "slow.json", size: 20, text: () => new Promise(resolve => { finish = resolve; }) };
  await mount({ onSelected: value => selections.push(value) });
  let pending;
  await act(async () => { pending = root.root.findByType("input").props.onChange({ target: { files: [slow] } }); });
  const newer = file(spec, "new.json");
  await select([newer]);
  await act(async () => { finish("{invalid"); await pending; });
  assert.equal(selections.at(-1), newer);
  assert.match(text(), /new.json/);
  assert.doesNotMatch(text(), /valid JSON from/);
  await act(async () => { pending = root.root.findByType("input").props.onChange({ target: { files: [slow] } }); });
  await act(async () => root.unmount());
  root = null;
  const count = selections.length;
  await act(async () => { finish(spec); await pending; });
  assert.equal(selections.length, count);
});

test("spec validation rejects unsupported extensions, malformed YAML and unsafe aliases", async () => {
  await assert.rejects(validateSpecFile(file(spec, "image.png")), /\.json, .yaml or .yml/);
  for (const content of [
    "openapi: [unterminated", "openapi: 3.0.3\npaths: {}\npaths: {}",
    "openapi: 3.0.3\npaths: &cycle { self: *cycle }", "openapi: 3.0.3\npaths: {}\nvalue: .inf",
    "openapi: 3.0.3\npaths: {}\nvalue: *missing",
    "openapi: 3.0.3\npaths: {}\na: &a [x,x,x,x,x]\nb: &b [*a,*a,*a,*a,*a]\nc: [*b,*b,*b,*b,*b]",
  ]) await assert.rejects(validateSpecFile(file(content, "api.yaml")), /valid YAML/);
  await assert.rejects(validateSpecFile(file("openapi: 3.0.3", "api.yml")), /paths object/);
  const yaml = "openapi: 3.0.3\npaths: {}";
  assert.equal(await validateSpecFile(file(yaml, "api.YAML")), yaml);
});

test("spec and HAR file sizes use the 2 MB byte boundary before reading", async () => {
  for (const validate of [validateSpecFile, input => readHarFile(input, [])]) {
    await assert.rejects(validate({ size: maxFileBytes + 1, text() { throw new Error("Must not read"); } }), /2 MB/);
  }
  const paddedSpec = spec + " ".repeat(maxFileBytes - spec.length);
  assert.equal((await validateSpecFile(file(paddedSpec))).openapi, "3.0.3");
  const har = '{"log":{"entries":[]}}';
  assert.deepEqual((await readHarFile(file(har + " ".repeat(maxFileBytes - har.length), "requests.har"), [])).suggestions, []);
  await assert.rejects(readHarFile(file(har, "requests.txt"), []), /\.har or .json/);
  await assert.rejects(readHarFile(file("{bad", "requests.har"), []), /valid HAR JSON/);
  await assert.rejects(readHarFile(file("{}", "requests.har"), []), /valid HAR archive/);
  await assert.rejects(readHarFile(file(JSON.stringify({ log: { entries: [] }, extra: "é".repeat(maxFileBytes / 2) }), "requests.har"), []), /2 MB/);
});
