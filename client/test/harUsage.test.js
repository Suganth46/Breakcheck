import assert from "node:assert/strict";
import test from "node:test";
import { suggestHarUsage } from "../src/harUsage.js";

const requestField = (field) => ({ location: "request", field });
const endpoint = {
  method: "POST",
  path: "/users/{id}",
  fields: [
    requestField("id"),
    requestField("limit"),
    requestField("name"),
    requestField("profile.email"),
    requestField("Authorization"),
    requestField("X-Request-Id"),
    { location: "response", field: "id" },
  ],
};

function har(entries) {
  return JSON.stringify({ log: { version: "1.2", entries } });
}

test("suggests only declared request fields from matching HAR requests", () => {
  const result = suggestHarUsage(har([
    {
      request: {
        method: "POST",
        url: "https://api.example.test/users/42?limit=10&token=top-secret",
        headers: [
          { name: "Authorization", value: "private-token" },
          { name: "x-request-id", value: "private-id" },
        ],
        postData: {
          mimeType: "application/json",
          text: JSON.stringify({
            name: "Private Name",
            profile: { email: "private@example.test" },
            password: "do-not-infer",
          }),
        },
      },
      response: { content: { text: '{"id":"response-only"}' } },
    },
    { request: { method: "GET", url: "https://api.example.test/users/42" } },
  ]), [endpoint]);

  assert.deepEqual(result.suggestions.map((entry) => entry.field).sort(), [
    "X-Request-Id", "id", "limit", "name", "profile.email",
  ]);
  assert.equal(result.matchedRequests, 1);
  assert.equal(result.unmatchedRequests, 1);
  assert.doesNotMatch(JSON.stringify(result), /top-secret|private-token|private-id|Private Name|private@example|response-only/);
});

test("suggests form fields, array item paths and additional-property wildcards", () => {
  const result = suggestHarUsage(har([
    {
      request: {
        method: "POST",
        url: "https://api.example.test/users",
        postData: {
          mimeType: "application/x-www-form-urlencoded",
          text: "name=Sam&filter%5Bname%5D=active",
          params: [{ name: "upload" }],
        },
      },
    },
    {
      request: {
        method: "POST",
        url: "https://api.example.test/users",
        postData: {
          mimeType: "application/json",
          text: JSON.stringify({ tags: ["one"], labels: { region: "west" } }),
        },
      },
    },
  ]), [{
    method: "POST",
    path: "/users",
    fields: ["name", "filter.name", "upload", "tags[]", "labels.*"].map(requestField),
  }]);

  assert.deepEqual(result.suggestions.map((entry) => entry.field), [
    "filter.name", "labels.*", "name", "tags[]", "upload",
  ]);
  assert.equal(result.matchedRequests, 2);
});

test("matches the root OpenAPI path", () => {
  const result = suggestHarUsage(har([{
    request: { method: "GET", url: "https://api.example.test/" },
  }]), [{
    method: "GET",
    path: "/",
    fields: [{ location: "response", field: "$" }],
  }]);

  assert.equal(result.matchedRequests, 1);
  assert.deepEqual(result.suggestions, []);
});

test("uses whole-body request usage only when the spec exposes no body fields", () => {
  const result = suggestHarUsage(har([{
    request: {
      method: "POST",
      url: "https://api.example.test/opaque",
      postData: { mimeType: "application/json", text: '{"custom":"value"}' },
    },
  }]), [{
    method: "POST",
    path: "/opaque",
    fields: [{ location: "request", field: "$" }],
  }]);

  assert.deepEqual(result.suggestions, [
    { method: "POST", path: "/opaque", location: "request", field: "$" },
  ]);
});

test("rejects malformed or oversized HAR input", () => {
  assert.throws(() => suggestHarUsage("{broken", [endpoint]), /valid HAR JSON/);
  assert.throws(() => suggestHarUsage(JSON.stringify({ log: {} }), [endpoint]), /valid HAR archive/);
  assert.throws(() => suggestHarUsage("x".repeat(10 * 1024 * 1024 + 1), [endpoint]), /10 MB/);
  assert.throws(() => suggestHarUsage(har(Array(10001).fill({})), [endpoint]), /too many entries/);
});
