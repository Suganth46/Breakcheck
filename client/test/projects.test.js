import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import React, { act } from "react";
import { create } from "react-test-renderer";
import { MemoryRouter } from "react-router-dom";
import App from "../src/App.jsx";
import { AuthProvider } from "../src/AuthContext.jsx";
import { Projects, SpecVersions } from "../src/Projects.jsx";
import { prepareSpecUpload } from "../src/specUpload.js";

const spec = { openapi: "3.0.3", paths: {} };
const file = (text = JSON.stringify(spec), name = "api.json") =>
  new File([text], name, {
    type: name.endsWith(".json") ? "application/json" : "application/yaml",
  });
const project = {
  id: 7,
  name: "Payments API",
  created_at: "2026-12-01T00:00:00Z",
};
let root;
const originalFetch = globalThis.fetch;
const text = () => JSON.stringify(root.toJSON());
const submit = async () =>
  act(async () =>
    root.root.findByType("form").props.onSubmit({ preventDefault() {} }),
  );
async function fillUpload(version = "1.0.0", uploadFile = file()) {
  await act(async () => {
    root.root
      .findByProps({ name: "version" })
      .props.onChange({ target: { value: version } });
    root.root
      .findByProps({ name: "spec" })
      .props.onChange({ target: { files: [uploadFile] } });
  });
}
async function mountSpecs(role = "owner") {
  await act(async () => {
    root = create(
      React.createElement(SpecVersions, {
        project,
        token: "test-token",
        role,
      }),
    );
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
  delete globalThis.sessionStorage;
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;
});

test("upload validation rejects missing files, invalid JSON and invalid OpenAPI", async () => {
  await assert.rejects(prepareSpecUpload("1", null), /Choose/);
  await assert.rejects(prepareSpecUpload(" ", file()), /Version/);
  await assert.rejects(prepareSpecUpload("1", file("{broken")), /valid JSON/);
  for (const value of [null, [], {}, { openapi: "3", paths: [] }]) {
    await assert.rejects(
      prepareSpecUpload("1", file(JSON.stringify(value))),
      /openapi string/,
    );
  }
  assert.deepEqual(await prepareSpecUpload(" 1.0 ", file()), {
    version: "1.0",
    content: spec,
  });
});

test("upload validation preserves YAML text for server-side parsing", async () => {
  const yaml = 'openapi: "3.0.3"\npaths: {}\n';
  assert.deepEqual(await prepareSpecUpload(" 1.0 ", file(yaml, "api.yaml")), {
    version: "1.0",
    content: yaml,
  });
  assert.deepEqual(await prepareSpecUpload(" 1.0 ", file(yaml, "api.yml")), {
    version: "1.0",
    content: yaml,
  });
  for (const type of ["application/yaml", "text/yaml"]) {
    assert.deepEqual(
      await prepareSpecUpload(" 1.0 ", new File([yaml], "api", { type })),
      { version: "1.0", content: yaml },
    );
  }
  assert.deepEqual(
    await prepareSpecUpload(" 1.0 ", new File([yaml], "api.yml")),
    { version: "1.0", content: yaml },
  );
  assert.deepEqual(
    await prepareSpecUpload(
      " 1.0 ",
      new File([yaml], "api.yaml", { type: "application/octet-stream" }),
    ),
    { version: "1.0", content: yaml },
  );
});

test("upload validation enforces both the file and complete UTF-8 request size", async () => {
  await assert.rejects(
    prepareSpecUpload("1", { size: 2097153 }),
    /2 MB or smaller/,
  );
  const content = { ...spec, description: "é".repeat(1048540) };
  const uploadFile = file(JSON.stringify(content));
  assert.ok(uploadFile.size <= 2097152);
  await assert.rejects(
    prepareSpecUpload("v".repeat(100), uploadFile),
    /request exceeds/,
  );
});

test("viewers can read versions but cannot mutate specs or the baseline", async () => {
  globalThis.fetch = async () => Response.json({
    specs: [{ id: 1, project_id: 7, version: "1.0.0", created_at: project.created_at }],
  });
  await mountSpecs("viewer");
  assert.match(text(), /1\.0\.0/);
  assert.equal(root.root.findAllByType("form").length, 0);
  assert.equal(root.root.findAllByType("button").length, 0);
});

for (const role of ["owner", "editor", "viewer"]) {
  test(`${role} sees the baseline badge and only permitted version actions`, async () => {
    globalThis.fetch = async () => Response.json({
      specs: [{ id: 1, version: "1.0.0", created_at: project.created_at }],
    });
    await act(async () => {
      root = create(React.createElement(SpecVersions, {
        project: { ...project, baseline_spec_id: 1 }, token: "test-token", role,
      }));
    });
    assert.equal(root.root.findByProps({ className: "baseline-badge" }).children[0], "Baseline");
    assert.equal(root.root.findAllByProps({ "aria-label": "Rename version 1.0.0" }).length, role === "viewer" ? 0 : 1);
    assert.equal(root.root.findAllByProps({ "aria-label": "Delete version 1.0.0" }).length, role === "viewer" ? 0 : 1);
    const menus = root.root.findAllByProps({ className: "row-menu" });
    assert.equal(menus.length, role === "viewer" ? 0 : 1);
    if (menus.length) assert.notEqual(menus[0].props.open, true);
  });
}

test("upload sends parsed JSON with the JWT, refreshes versions and resets the form", async () => {
  let saved = false;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "/api/projects/7/specs");
    assert.equal(options.headers.get("Authorization"), "Bearer test-token");
    if (options.method === "POST") {
      assert.deepEqual(JSON.parse(options.body), {
        version: "1.0.0",
        content: spec,
      });
      saved = true;
      return Response.json({ spec: { version: "1.0.0" } }, { status: 201 });
    }
    return Response.json({
      specs: saved
        ? [
            {
              id: 1,
              project_id: 7,
              version: "1.0.0",
              created_at: project.created_at,
            },
          ]
        : [],
    });
  };
  await mountSpecs();
  assert.match(text(), /No versions uploaded/);
  await fillUpload();
  await submit();
  assert.match(text(), /Version 1.0.0 uploaded/);
  assert.doesNotMatch(text(), /No versions uploaded/);
  assert.equal(root.root.findByProps({ name: "version" }).props.value, "");
});

test("upload sends YAML text and offers YAML file types", async () => {
  const yaml = 'openapi: "3.0.3"\npaths: {}\n';
  let uploaded = false;
  globalThis.fetch = async (url, options) => {
    if (options.method === "POST") {
      assert.deepEqual(JSON.parse(options.body), {
        version: "1.0.0",
        content: yaml,
      });
      uploaded = true;
      return Response.json({ spec: { version: "1.0.0" } }, { status: 201 });
    }
    return Response.json({ specs: [] });
  };
  await mountSpecs();
  const uploadInput = root.root.findByProps({ name: "spec" });
  assert.match(uploadInput.props.accept, /\.yaml/);
  await fillUpload("1.0.0", file(yaml, "api.yaml"));
  await submit();
  assert.equal(uploaded, true);
  assert.match(text(), /Version 1.0.0 uploaded/);
});

test("duplicate versions keep the selected inputs and show the server error", async () => {
  globalThis.fetch = async (url, options) =>
    options.method === "POST"
      ? Response.json(
          { error: "Version already exists in this project" },
          { status: 409 },
        )
      : Response.json({ specs: [] });
  await mountSpecs();
  await fillUpload();
  await submit();
  assert.match(text(), /Version already exists/);
  assert.equal(root.root.findByProps({ name: "version" }).props.value, "1.0.0");
});

test("invalid file is rejected before a POST", async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return Response.json({ specs: [] });
  };
  await mountSpecs();
  await fillUpload("1", file("invalid"));
  await submit();
  assert.equal(calls, 1);
  assert.match(text(), /valid JSON/);
});

test("list failure offers retry and recovers to the empty state", async () => {
  globalThis.fetch = async () => {
    throw new Error("offline");
  };
  await mountSpecs();
  assert.match(text(), /Could not reach/);
  globalThis.fetch = async () => Response.json({ specs: [] });
  await act(async () =>
    root.root
      .findAllByType("button")
      .find((button) => button.children.includes("Try again"))
      .props.onClick(),
  );
  assert.match(text(), /No versions uploaded/);
});

test("pending version requests show loading instead of an empty list", async () => {
  let resolve;
  globalThis.fetch = () =>
    new Promise((done) => {
      resolve = done;
    });
  await mountSpecs();
  assert.match(text(), /Loading versions/);
  assert.doesNotMatch(text(), /No versions uploaded/);
  await act(async () => resolve(Response.json({ specs: [] })));
  assert.match(text(), /No versions uploaded/);
});

test("creating a project refreshes the list with a link to its spec screen", async () => {
  const token = `header.${Buffer.from(JSON.stringify({ exp: Date.now() / 1000 + 3600 })).toString("base64url")}.signature`;
  globalThis.window = new EventTarget();
  globalThis.sessionStorage = {
    getItem: () =>
      JSON.stringify({ token, user: { email: "test@example.test" } }),
    removeItem() {},
  };
  let saved = false;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "/api/projects");
    assert.equal(options.headers.get("Authorization"), `Bearer ${token}`);
    if (options.method === "POST") {
      assert.deepEqual(JSON.parse(options.body), { name: "Payments API" });
      saved = true;
      return Response.json({ project }, { status: 201 });
    }
    return Response.json({ projects: saved ? [project] : [] });
  };
  await act(async () => {
    root = create(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(AuthProvider, null, React.createElement(Projects)),
      ),
    );
  });
  assert.match(text(), /No projects yet/);
  await act(async () =>
    root.root
      .findByProps({ name: "name" })
      .props.onChange({ target: { value: " Payments API " } }),
  );
  await submit();
  assert.match(text(), /Created Payments API/);
  assert.equal(root.root.findByType("a").props.href, "/projects/7");
});

test("a project URL redirects signed-out users to login", async () => {
  globalThis.window = new EventTarget();
  globalThis.sessionStorage = { getItem: () => null, removeItem() {} };
  globalThis.fetch = async () => {
    throw new Error("No request expected");
  };
  await act(async () => {
    root = create(
      React.createElement(
        MemoryRouter,
        { initialEntries: ["/projects/7"] },
        React.createElement(AuthProvider, null, React.createElement(App)),
      ),
    );
  });
  assert.match(text(), /Welcome back/);
  assert.doesNotMatch(text(), /Upload spec/);
});

test("project routes refuse unknown projects without requesting their specs", async () => {
  const token = `header.${Buffer.from(JSON.stringify({ exp: Date.now() / 1000 + 3600 })).toString("base64url")}.signature`;
  globalThis.window = new EventTarget();
  globalThis.sessionStorage = {
    getItem: () =>
      JSON.stringify({ token, user: { email: "test@example.test" } }),
    removeItem() {},
  };
  globalThis.fetch = async (url) => {
    assert.equal(url, "/api/projects");
    return Response.json({ projects: [] });
  };
  await act(async () => {
    root = create(
      React.createElement(
        MemoryRouter,
        { initialEntries: ["/projects/999"] },
        React.createElement(AuthProvider, null, React.createElement(App)),
      ),
    );
  });
  assert.match(text(), /Project not found/);
  assert.doesNotMatch(text(), /Upload spec/);
});

test("version history renders metadata without fetching full specs", async () => {
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(url);
    return Response.json({
      specs: [
        {
          id: 2,
          project_id: 7,
          version: "2.0.0",
          created_at: project.created_at,
        },
        {
          id: 1,
          project_id: 7,
          version: "1.0.0",
          created_at: project.created_at,
        },
      ],
    });
  };
  await mountSpecs();
  assert.match(text(), /2.0.0/);
  assert.match(text(), /1.0.0/);
  assert.equal(root.root.findAllByType("time").length, 2);
  assert.deepEqual(calls, ["/api/projects/7/specs"]);
});

test("selecting a CI baseline saves its ID and updates the project display", async () => {
  let selected;
  globalThis.fetch = async (url, options) => {
    if (options.method === "PUT") {
      assert.equal(url, "/api/projects/7/baseline");
      assert.equal(options.headers.get("Authorization"), "Bearer test-token");
      selected = JSON.parse(options.body);
      return Response.json({ project: { ...project, baseline_spec_id: 2 } });
    }
    return Response.json({
      specs: [
        {
          id: 2,
          project_id: 7,
          version: "2.0.0",
          created_at: project.created_at,
        },
      ],
    });
  };
  await mountSpecs();
  assert.match(text(), /No CI baseline selected/);
  await act(async () =>
    root.root
      .findByProps({ "aria-label": "Use 2.0.0 as CI baseline" })
      .props.onClick(),
  );
  assert.deepEqual(selected, { spec_id: 2 });
  assert.match(text(), /CI baseline: 2.0.0/);
  assert.equal(
    root.root.findByProps({ "aria-label": "Current CI baseline 2.0.0" }).props
      .disabled,
    true,
  );
});

test("a failed baseline change keeps the original pinned version", async () => {
  globalThis.fetch = async (url, options) =>
    options.method === "PUT"
      ? Response.json({ error: "Not Found" }, { status: 404 })
      : Response.json({
          specs: [1, 2].map((id) => ({
            id,
            project_id: 7,
            version: `${id}.0.0`,
            created_at: project.created_at,
          })),
        });
  await act(async () => {
    root = create(
      React.createElement(SpecVersions, {
        project: { ...project, baseline_spec_id: 1 },
        token: "test-token",
        role: "owner",
      }),
    );
  });
  await act(async () =>
    root.root
      .findByProps({ "aria-label": "Use 2.0.0 as CI baseline" })
      .props.onClick(),
  );
  assert.match(text(), /Not Found/);
  assert.match(text(), /CI baseline: 1.0.0/);
  assert.equal(
    root.root.findByProps({ "aria-label": "Current CI baseline 1.0.0" }).props
      .disabled,
    true,
  );
});

test("uploading a new spec does not change the displayed baseline", async () => {
  let uploaded = false;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "/api/projects/7/specs");
    if (options.method === "POST") {
      uploaded = true;
      return Response.json(
        { spec: { id: 2, version: "2.0.0" } },
        { status: 201 },
      );
    }
    return Response.json({
      specs: (uploaded ? [2, 1] : [1]).map((id) => ({
        id,
        project_id: 7,
        version: `${id}.0.0`,
        created_at: project.created_at,
      })),
    });
  };
  await act(async () => {
    root = create(
      React.createElement(SpecVersions, {
        project: { ...project, baseline_spec_id: 1 },
        token: "test-token",
        role: "owner",
      }),
    );
  });
  await fillUpload("2.0.0");
  await submit();
  assert.match(text(), /CI baseline: 1.0.0/);
  assert.ok(
    root.root.findByProps({ "aria-label": "Use 2.0.0 as CI baseline" }),
  );
});
