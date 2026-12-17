import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import React, { act } from "react";
import { create } from "react-test-renderer";
import { Comparisons, ComparisonReport } from "../src/Comparisons.jsx";

const specs = [
  { id: 2, project_id: 7, version: "2.0", created_at: "2026-12-02T00:00:00Z" },
  { id: 1, project_id: 7, version: "1.0", created_at: "2026-12-01T00:00:00Z" },
];
const comparison = {
  id: 9,
  from_spec_id: 1,
  to_spec_id: 2,
  created_at: "2026-12-01T00:00:00Z",
  result: {
    summary: { total: 2, breaking: 1, safe: 1 },
    impact: { affected_clients: 1, unmatched_breaking_changes: 0 },
    changes: [
      {
        severity: "breaking",
        method: "GET",
        path: "/users",
        location: "response",
        field: "id",
        message: "Response id was removed",
        affected_clients: [
          {
            id: 3,
            name: "Mobile",
            owner_name: "Alex",
            owner_contact: "alex@example.test",
            reason: "Response id was removed",
            field_usage: [
              {
                method: "GET",
                path: "/users",
                location: "response",
                field: "id",
              },
            ],
          },
        ],
      },
      {
        severity: "safe",
        method: "GET",
        path: "/health",
        message: "Endpoint was added",
        affected_clients: [],
      },
    ],
  },
};
let root;
const originalFetch = globalThis.fetch;
const text = () => JSON.stringify(root.toJSON());
async function mount(role = "owner") {
  await act(async () => {
    root = create(
      React.createElement(Comparisons, {
        project: { id: 7 },
        token: "token",
        role,
      }),
    );
  });
}
async function choose(from = "1", to = "2") {
  await act(async () => {
    root.root
      .findByProps({ name: "from" })
      .props.onChange({ target: { value: from } });
    root.root
      .findByProps({ name: "to" })
      .props.onChange({ target: { value: to } });
  });
}
const submit = () =>
  act(async () =>
    root.root.findByType("form").props.onSubmit({ preventDefault() {} }),
  );
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  root = null;
  globalThis.fetch = originalFetch;
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;
});

test("runs a comparison using metadata-only versions and displays impact", async () => {
  let saved = false;
  globalThis.fetch = async (url, options) => {
    assert.equal(options.headers.get("Authorization"), "Bearer token");
    assert.ok(
      ["/api/projects/7/specs", "/api/projects/7/comparisons"].includes(url),
    );
    if (url.endsWith("/specs")) return Response.json({ specs });
    if (options.method === "POST") {
      assert.equal(url, "/api/projects/7/comparisons");
      assert.deepEqual(JSON.parse(options.body), { from: 1, to: 2 });
      saved = true;
      return Response.json({ comparison }, { status: 201 });
    }
    return Response.json({ comparisons: saved ? [comparison] : [] });
  };
  await mount();
  assert.match(text(), /No comparisons yet/);
  await choose();
  await submit();
  for (const value of [
    "Response id was removed",
    "Endpoint was added",
    "Mobile",
    "Alex",
    "alex@example.test",
    "Matched usage",
  ])
    assert.ok(text().includes(value), value);
  assert.equal(
    root.root.findByProps({
      className: "history-button",
      "aria-pressed": true,
    }).type,
    "button",
  );
});

test("viewers can read comparison history but cannot run comparisons", async () => {
  globalThis.fetch = async (url) => url.endsWith("/specs")
    ? Response.json({ specs })
    : Response.json({ comparisons: [comparison] });
  await mount("viewer");
  assert.match(text(), /Comparison history/);
  assert.match(text(), /Viewer access: comparison history is read-only/);
  assert.equal(root.root.findAllByType("form").length, 0);
  assert.equal(root.root.findAllByType("select").length, 0);
});

test("same-version selection is blocked without a POST", async () => {
  let posts = 0;
  globalThis.fetch = async (url, options) => {
    if (options.method === "POST") posts++;
    return Response.json(
      url.endsWith("/specs") ? { specs } : { comparisons: [] },
    );
  };
  await mount();
  await choose("1", "1");
  await submit();
  assert.equal(posts, 0);
  assert.match(text(), /Choose two different spec versions/);
});

test("reports a webhook failure while keeping the saved comparison visible", async () => {
  globalThis.fetch = async (url, options) => {
    if (options.method === "POST") {
      return Response.json(
        { comparison, notifications: { status: "failed", reason: "timeout" } },
        { status: 201 },
      );
    }
    return Response.json(
      url.endsWith("/specs") ? { specs } : { comparisons: [] },
    );
  };
  await mount();
  await choose();
  await submit();
  assert.match(text(), /comparison was saved, but owner notifications failed/);
  assert.match(text(), /Response id was removed/);
});

test("history displays the saved snapshot without creating another comparison", async () => {
  globalThis.fetch = async (url, options) => {
    assert.notEqual(options.method, "POST");
    return Response.json(
      url.endsWith("/specs") ? { specs } : { comparisons: [comparison] },
    );
  };
  await mount();
  await act(async () =>
    root.root.findByProps({ "aria-pressed": false }).props.onClick(),
  );
  assert.match(text(), /alex@example.test/);
  assert.match(text(), /reflect the time this comparison was run/);
});

test("comparison errors preserve version selections and clear a previous report", async () => {
  globalThis.fetch = async (url, options) =>
    options.method === "POST"
      ? Response.json({ error: "Spec cannot be compared" }, { status: 400 })
      : Response.json(
          url.endsWith("/specs") ? { specs } : { comparisons: [comparison] },
        );
  await mount();
  await act(async () =>
    root.root.findByProps({ "aria-pressed": false }).props.onClick(),
  );
  await choose();
  await submit();
  assert.match(text(), /Spec cannot be compared/);
  assert.doesNotMatch(text(), /alex@example.test/);
  assert.equal(root.root.findByProps({ name: "from" }).props.value, "1");
});

test("fewer than two specs explains the prerequisite", async () => {
  globalThis.fetch = async (url) =>
    Response.json(url.endsWith("/specs") ? { specs: [] } : { comparisons: [] });
  await mount();
  assert.match(text(), /Upload at least two spec versions/);
  assert.equal(root.root.findAllByType("form").length, 0);
});

test("list failures can be retried", async () => {
  globalThis.fetch = async () => {
    throw new Error("offline");
  };
  await mount();
  assert.match(text(), /Could not reach/);
  globalThis.fetch = async (url) =>
    Response.json(url.endsWith("/specs") ? { specs } : { comparisons: [] });
  await act(async () => {
    for (const button of root.root.findAllByType("button"))
      button.props.onClick();
  });
  assert.match(text(), /No comparisons yet/);
  assert.equal(root.root.findAllByType("select").length, 2);
});

test("empty results and missing impact data are explained", async () => {
  const empty = {
    ...comparison,
    result: { summary: { total: 0, breaking: 0, safe: 0 }, changes: [] },
  };
  await act(async () => {
    root = create(
      React.createElement(ComparisonReport, {
        comparison: empty,
        versionName: (id) => `Version ${id}`,
      }),
    );
  });
  assert.match(text(), /No changes detected/);
  assert.match(text(), /no impact data/);
  assert.match(text(), /Unavailable/);
});

for (const [count, expected] of [
  [0, null],
  [1, "1 breaking change has no matching registered usage."],
  [2, "2 breaking changes have no matching registered usage."],
]) {
  test(`report describes ${count} unmatched breaking changes`, async () => {
    const report = structuredClone(comparison);
    const [breaking, safe] = report.result.changes;
    report.result.changes = [
      ...Array.from({ length: count }, () => ({ ...breaking, affected_clients: [] })),
      safe,
    ];
    report.result.summary = { total: count + 1, breaking: count, safe: 1 };
    report.result.impact = { affected_clients: 0, unmatched_breaking_changes: count };
    await act(async () => {
      root = create(React.createElement(ComparisonReport, { comparison: report, versionName: String }));
    });
    const warnings = root.root.findAllByProps({ className: "notice notice-warning" });
    assert.equal(warnings.length, expected ? 1 : 0);
    if (expected) {
      assert.ok(warnings[0].children.join("").startsWith(expected));
      assert.match(text(), /does not prove that no apps are affected/);
    }
    assert.match(text(), /No affected apps were identified from registered usage/);
    assert.doesNotMatch(text(), /No affected app paths match this severity filter/);
  });
}

test("impact map links changes to apps and owners and severity filters update the report", async () => {
  await act(async () => {
    root = create(
      React.createElement(ComparisonReport, {
        comparison,
        versionName: (id) => `Version ${id}`,
      }),
    );
  });
  assert.ok(root.root.findAllByType("dt").some(label => label.children.join("") === "Affected app"));
  assert.match(text(), /Change to app impact map/);
  assert.match(text(), /Mobile/);
  assert.match(text(), /Alex/);
  assert.match(text(), /alex@example\.test/);
  assert.equal(
    root.root.findByProps({ "aria-label": "Show all changes" }).props[
      "aria-pressed"
    ],
    true,
  );

  await act(async () =>
    root.root
      .findByProps({ "aria-label": "Show safe changes" })
      .props.onClick(),
  );
  assert.match(text(), /Endpoint was added/);
  assert.doesNotMatch(text(), /Response id was removed/);
  // Filtering details must not hide the report-wide owner summary.
  assert.match(text(), /alex@example\.test/);
  assert.match(text(), /No affected app paths match this severity filter/);
  assert.equal(
    root.root.findByProps({ "aria-label": "Show safe changes" }).props[
      "aria-pressed"
    ],
    true,
  );

  await act(async () =>
    root.root
      .findByProps({ "aria-label": "Show breaking changes" })
      .props.onClick(),
  );
  assert.match(text(), /Response id was removed/);
  assert.doesNotMatch(text(), /Endpoint was added/);
  assert.match(text(), /Mobile/);
  assert.match(text(), /Alex/);
});

test("impact summary leads with unique apps and owners and survives severity filtering", async () => {
  const report = structuredClone(comparison);
  const breaking = report.result.changes[0];
  const secondApp = { ...breaking.affected_clients[0], id: 4, name: "Web", owner_name: "Sam" };
  report.result.changes.push({ ...breaking, affected_clients: [...breaking.affected_clients, secondApp] });
  report.result.impact.affected_clients = 2;
  report.result.summary = { total: 3, breaking: 2, safe: 1 };
  await act(async () => {
    root = create(React.createElement(ComparisonReport, { comparison: report, versionName: String }));
  });
  assert.equal(root.root.findByProps({ className: "impact-verdict" }).children.join(""), "2 apps affected");
  assert.equal(root.root.findByProps({ className: "affected-count has-impact" }).findByType("dd").children[0], "2");
  const summary = root.root.findByProps({ className: "affected-apps-summary" });
  assert.deepEqual(summary.findAllByType("strong").map(node => node.children[0]), ["Mobile", "Web"]);
  assert.deepEqual(summary.findAllByType("span").map(node => node.children.join("")),
    ["Alex · alex@example.test", "Sam · alex@example.test"]);
  assert.ok(text().indexOf("affected-apps-summary") < text().indexOf("severity-filters"));
  await act(async () => root.root.findByProps({ "aria-label": "Show safe changes" }).props.onClick());
  assert.equal(root.root.findByProps({ className: "impact-verdict" }).children.join(""), "2 apps affected");
  assert.equal(root.root.findByProps({ className: "affected-apps-summary" }).findAllByType("li").length, 2);
});

test("safe changes start collapsed, open under Safe, and collapse again under All", async () => {
  await act(async () => {
    root = create(React.createElement(ComparisonReport, { comparison, versionName: String }));
  });
  const safe = () => root.root.findByProps({ "aria-label": "safe changes" });
  assert.equal(safe().type, "details");
  assert.equal(safe().props.open, false);
  assert.match(safe().findByType("summary").children.join(""), /Safe change \(1\)/);
  await act(async () => root.root.findByProps({ "aria-label": "Show safe changes" }).props.onClick());
  assert.equal(safe().props.open, true);
  await act(async () => root.root.findByProps({ "aria-label": "Show all changes" }).props.onClick());
  assert.equal(safe().props.open, false);
});

for (const [count, verdict] of [[0, "No registered apps affected"], [1, "1 app affected"], [null, "App impact unavailable"]]) {
  test(`impact verdict distinguishes ${count} affected apps`, async () => {
    const report = structuredClone(comparison);
    if (count === null) delete report.result.impact;
    else report.result.impact.affected_clients = count;
    if (count !== 1) report.result.changes[0].affected_clients = [];
    await act(async () => {
      root = create(React.createElement(ComparisonReport, { comparison: report, versionName: String }));
    });
    assert.equal(root.root.findByProps({ className: "impact-verdict" }).children.join(""), verdict);
    assert.equal(root.root.findAllByProps({ className: "affected-count has-impact" }).length, count === 1 ? 1 : 0);
    assert.equal(root.root.findAllByProps({ className: "affected-apps-summary" }).length, count === 1 ? 1 : 0);
    if (count === null) assert.doesNotMatch(text(), /No registered apps affected/);
  });
}

test("history and report keep saved version names after both specs are deleted", async () => {
  const saved = { ...comparison, from_spec_id: null, to_spec_id: null,
    from_version: "release-old", to_version: "release-new" };
  globalThis.fetch = async url => Response.json(url.endsWith('/specs')
    ? { specs: [] } : { comparisons: [saved] });
  await mount();
  const button = root.root.findByProps({ "aria-pressed": false });
  assert.match(JSON.stringify(button.children), /release-old/);
  assert.match(JSON.stringify(button.children), /release-new/);
  await act(async () => button.props.onClick());
  const heading = root.root.findByProps({ id: 'report-heading' });
  assert.match(JSON.stringify(heading.children), /release-old/);
  assert.match(JSON.stringify(heading.children), /release-new/);
  assert.match(text(), /Response id was removed/);
  assert.doesNotMatch(text(), /Spec #null/);
});

test("queued notifications show background delivery rather than claiming success", async () => {
  globalThis.fetch = async (url, options) => options.method === 'POST'
    ? Response.json({ comparison, notifications: { status: 'queued', owner_count: 1 } }, { status: 201 })
    : Response.json(url.endsWith('/specs') ? { specs } : { comparisons: [] });
  await mount();
  await choose();
  await submit();
  assert.match(text(), /queued for background delivery/);
  assert.doesNotMatch(text(), /webhook accepted updates/);
});

test("warning filter shows only warnings, their matched apps and their owners", async () => {
  const report = structuredClone(comparison);
  const [breaking] = report.result.changes;
  const app = { ...breaking.affected_clients[0], id: 5, name: "Exports", owner_name: "Sam", reason: "Response 202 was added" };
  report.result.changes.push({
    severity: "warning", method: "POST", path: "/exports",
    message: "Response 202 was added", affected_clients: [app],
  });
  report.result.summary = { total: 3, breaking: 1, warning: 1, safe: 1 };
  report.result.impact.affected_clients = 2;
  await act(async () => {
    root = create(React.createElement(ComparisonReport, { comparison: report, versionName: String }));
  });
  const filter = root.root.findByProps({ "aria-label": "Show warning changes" });
  assert.equal(filter.children.join(""), "Warning (1)");
  assert.deepEqual(root.root.findByProps({ className: "warning-count" }).findByType("dd").children, ["1"]);
  assert.match(text(), /Exports/);
  await act(async () => filter.props.onClick());
  assert.equal(filter.props["aria-pressed"], true);
  assert.equal(root.root.findByProps({ className: "change-badge warning" }).children[0], "Warning");
  assert.match(text(), /Response 202 was added/);
  assert.doesNotMatch(text(), /Endpoint was added|Response id was removed/);
  const map = root.root.findByProps({ className: "impact-graph" });
  assert.equal(map.findAllByProps({ className: "impact-path" }).length, 1);
  assert.equal(map.findByProps({ className: "impact-node owner-node" }).findByType("strong").children[0], "Sam");
});

test("older comparisons display zero warnings without changing their counts", async () => {
  await act(async () => {
    root = create(React.createElement(ComparisonReport, { comparison, versionName: String }));
  });
  const filter = root.root.findByProps({ "aria-label": "Show warning changes" });
  assert.equal(filter.children.join(""), "Warning (0)");
  await act(async () => filter.props.onClick());
  assert.match(text(), /No warnings\./);
});

test("enum changes show typed values and stay in the correct severity filter", async () => {
  const report = structuredClone(comparison);
  const change = (type, severity, location, enumValue) => ({
    type, severity, location, enumValue, method: "POST", path: "/orders", field: "state", affected_clients: [],
  });
  report.result = {
    summary: { total: 4, breaking: 1, warning: 1, safe: 2 },
    changes: [
      change("enum_value_removed", "breaking", "request", "pending"),
      change("enum_value_added", "warning", "response", "scheduled"),
      change("enum_value_added", "safe", "request", false),
      change("enum_value_removed", "safe", "response", null),
    ],
  };
  await act(async () => {
    root = create(React.createElement(ComparisonReport, { comparison: report, versionName: String }));
  });
  const values = () => root.root.findAllByType("code").map(item => item.children[0]);
  assert.deepEqual(values(), ['"pending"', '"scheduled"', "false", "null"]);
  assert.match(text(), /Requests no longer accept/);
  await act(async () => root.root.findByProps({ "aria-label": "Show warning changes" }).props.onClick());
  assert.deepEqual(values(), ['"scheduled"']);
  assert.match(text(), /fixed list of values/);
  await act(async () => root.root.findByProps({ "aria-label": "Show safe changes" }).props.onClick());
  assert.deepEqual(values(), ["false", "null"]);
});
