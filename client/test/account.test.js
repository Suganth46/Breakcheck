import assert from 'node:assert/strict';
import { test } from 'node:test';
import React, { act } from 'react';
import { create } from 'react-test-renderer';
import { MemoryRouter } from 'react-router-dom';
import { Account } from '../src/Account.jsx';
import { AuthProvider } from '../src/AuthContext.jsx';

test('account forms validate confirmation, submit own password, and confirm destructive deletion', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const oldFetch = globalThis.fetch;
  const token = `header.${Buffer.from(JSON.stringify({ exp: Date.now() / 1000 + 3600 })).toString('base64url')}.signature`;
  globalThis.sessionStorage = { getItem: () => JSON.stringify({ token, user: { email: 'me@example.test' } }), setItem() {}, removeItem() {} };
  globalThis.window = new EventTarget();
  let confirm = false, calls = [];
  window.confirm = () => confirm;
  globalThis.fetch = async (url, options) => {
    if (url === '/api/health') return Response.json({ status: 'ok', database: 'connected' });
    if (url === '/api/projects') return Response.json({ projects: [] });
    calls.push({ url, method: options.method, body: JSON.parse(options.body) });
    return Response.json({ error: 'Current password is incorrect' }, { status: 400 });
  };
  let root;
  try {
    await act(async () => { root = create(React.createElement(MemoryRouter, null, React.createElement(AuthProvider, null, React.createElement(Account)))); });
    const input = async (name, value) => act(async () => root.root.findByProps({ name }).props.onChange({ target: { value, checked: value } }));
    const submit = async index => act(async () => root.root.findAllByType('form')[index].props.onSubmit({ preventDefault() {} }));
    await input('current_password', 'old-password');
    await input('new_password', 'new-password');
    await input('confirmation', 'different');
    await submit(0);
    assert.equal(calls.length, 0);
    assert.match(JSON.stringify(root.toJSON()), /must match/);
    await input('confirmation', 'new-password');
    await submit(0);
    assert.deepEqual(calls[0], { url: '/api/auth/password', method: 'PATCH', body: { current_password: 'old-password', new_password: 'new-password' } });
    assert.match(JSON.stringify(root.toJSON()), /Current password is incorrect/);
    await input('delete_password', 'old-password');
    await input('confirm_delete', true);
    await submit(1);
    assert.equal(calls.length, 1);
    confirm = true;
    await submit(1);
    assert.deepEqual(calls[1], { url: '/api/auth/account', method: 'DELETE', body: { current_password: 'old-password', delete_owned_projects: true } });
  } finally {
    if (root) await act(async () => root.unmount());
    globalThis.fetch = oldFetch;
    delete globalThis.sessionStorage;
    delete globalThis.window;
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});
