import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import React, { act } from "react";
import { create } from "react-test-renderer";
import { ProjectMembers } from "../src/ProjectMembers.jsx";

const owner = {
  id: 1,
  name: "Alice",
  email: "alice@example.test",
  role: "owner",
};
let root;
const originalFetch = globalThis.fetch;
const text = () => JSON.stringify(root.toJSON());

async function mount(role) {
  await act(async () => {
    root = create(
      React.createElement(ProjectMembers, {
        project: { id: 7 },
        token: "token",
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
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;
});

test("owner can add an existing account with the selected role", async () => {
  let members = [owner];
  let added;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "/api/projects/7/members");
    if (options.method === "POST") {
      added = JSON.parse(options.body);
      members = [
        ...members,
        { id: 2, name: "Bob", email: added.email, role: added.role },
      ];
      return Response.json({ member: members[1] }, { status: 201 });
    }
    return Response.json({ members });
  };
  await mount("owner");
  await act(async () => {
    root.root.findByProps({ name: "member-email" }).props.onChange({
      target: { value: "bob@example.test" },
    });
    root.root.findAllByType("select")[0].props.onChange({
      target: { value: "editor" },
    });
  });
  await act(async () =>
    root.root.findByType("form").props.onSubmit({ preventDefault() {} }),
  );
  assert.deepEqual(added, { email: "bob@example.test", role: "editor" });
  assert.match(text(), /Added bob@example\.test as editor/);
  assert.match(text(), /bob@example\.test/);
  assert.match(text(), /"editor"/);
});

test("editors and viewers can see the roster but cannot manage members", async () => {
  globalThis.fetch = async () => Response.json({
    members: [owner, { id: 2, name: "Bob", email: "bob@example.test", role: "editor" }],
  });
  for (const role of ["editor", "viewer"]) {
    await mount(role);
    assert.match(text(), /alice@example\.test/);
    assert.match(text(), /"owner"/);
    assert.match(text(), /bob@example\.test/);
    assert.match(text(), /"editor"/);
    assert.match(text(), /Only the project owner can manage members/);
    assert.equal(root.root.findAllByType("form").length, 0);
    assert.equal(root.root.findAllByType("select").length, 0);
    await act(async () => root.unmount());
    root = null;
  }
});

test('member email validates inline before posting and shows account lookup errors by the field', async () => {
  let posts = 0;
  globalThis.fetch = async (_url, options) => {
    if (options.method === 'POST') {
      posts++;
      return Response.json({ error: 'User not found' }, { status: 404 });
    }
    return Response.json({ members: [owner] });
  };
  await mount('owner');
  const email = () => root.root.findByType('input');
  assert.equal(email().props.autoComplete, 'email');
  assert.equal(email().props.type, 'email');
  await act(async () => email().props.onChange({ target: { value: 'bad-address' } }));
  const submit = () => act(async () => root.root.findByType('form').props.onSubmit({ preventDefault() {} }));
  await submit();
  assert.equal(posts, 0);
  assert.equal(email().props['aria-invalid'], true);
  assert.match(text(), /Enter a valid email address/);
  await act(async () => email().props.onChange({ target: { value: 'owner@company.com' } }));
  assert.equal(email().props['aria-invalid'], false);
  await submit();
  assert.equal(posts, 1);
  const errorId = email().props['aria-describedby'].split(' ')[1];
  assert.equal(root.root.findByProps({ id: errorId }).children.join(''), 'User not found');
});
