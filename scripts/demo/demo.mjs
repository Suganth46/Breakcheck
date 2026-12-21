import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const origin = process.env.DEMO_API_URL || 'http://127.0.0.1:3000';
const email = process.env.DEMO_EMAIL || 'demo@example.test';
const password = process.env.DEMO_PASSWORD;

async function request(path, { token, body, method = 'GET' } = {}) {
  const response = await fetch(new URL(path, origin), {
    method, redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = response.status === 204 ? null : await response.json();
  if (!response.ok) throw Object.assign(new Error(`Demo API request failed: ${method} ${path} (HTTP ${response.status})`), { status: response.status });
  return data;
}

async function main() {
  if (!password || [...password].length < 8 || Buffer.byteLength(password) > 72) {
    throw new Error('Set DEMO_PASSWORD to 8 or more characters (at most 72 UTF-8 bytes). Use it to sign in to the demo.');
  }
  const url = new URL(origin);
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/'
      || (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) {
    throw new Error('DEMO_API_URL must be an HTTPS origin, or loopback HTTP for local use.');
  }
  let token;
  try { ({ token } = await request('/api/auth/login', { method: 'POST', body: { email, password } })); }
  catch (error) {
    if (error.status !== 401) throw error;
    await request('/api/auth/register', { method: 'POST', body: { name: 'Demo Developer', email, password } });
    ({ token } = await request('/api/auth/login', { method: 'POST', body: { email, password } }));
  }
  const { project } = await request('/api/projects', { token, method: 'POST', body: { name: `Users API demo ${new Date().toISOString()}` } });
  const path = `/api/projects/${project.id}`;
  const versions = [];
  for (const version of [1, 2]) {
    const content = JSON.parse(await readFile(new URL(`../../samples/users-v${version}.json`, import.meta.url), 'utf8'));
    const { spec } = await request(`${path}/specs`, { token, method: 'POST', body: { version: `${version}.0.0`, content } });
    versions.push(spec);
  }
  await request(`${path}/baseline`, { token, method: 'PUT', body: { spec_id: versions[0].id } });
  await request(`${path}/clients`, { token, method: 'POST', body: {
    name: 'Mobile App', owner_name: 'Alex Chen', owner_contact: 'alex@example.test',
    field_usage: [{ method: 'GET', path: '/users/{id}', location: 'response', field: 'id' }],
  } });
  const { comparison } = await request(`${path}/comparisons`, { token, method: 'POST', body: { from: versions[0].id, to: versions[1].id } });
  const { summary, impact } = comparison.result;
  if (summary.breaking !== 1 || summary.safe !== 1 || impact.affected_clients !== 1) throw new Error('Demo results differ from the expected rename scenario.');
  // Exercise the actual CI script with a temporary key and revoke it afterward.
  const key = await request(`${path}/keys`, { token, method: 'POST' });
  try {
    const code = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [fileURLToPath(new URL('../check-api.mjs', import.meta.url))], {
        env: { ...process.env, BREAKCHECK_URL: origin, BREAKCHECK_API_KEY: key.key,
          BREAKCHECK_FROM: '', BREAKCHECK_SPEC: fileURLToPath(new URL('../../samples/users-v2.json', import.meta.url)) },
        stdio: 'inherit',
      });
      child.on('error', reject);
      child.on('close', resolve);
    });
    if (code !== 1) throw new Error(`Expected CI exit 1, received ${code}.`);
    console.log('CI correctly rejected the affected breaking change (exit 1).');
  } finally {
    await request(`${path}/keys`, { token, method: 'DELETE', body: { key_id: key.id } });
  }
  console.log(`Demo ready: project ${project.id}; 1 breaking change, 1 safe change, 1 affected app.`);
  console.log(`Sign in with DEMO_EMAIL (default demo@example.test) and your DEMO_PASSWORD. Open /projects/${project.id} and select the saved comparison.`);
  console.log('The temporary CI key was revoked. Existing projects were not changed.');
}

main().catch(error => {
  console.error(error.status === 409 ? 'Demo account already exists with another password. Use its password or a different DEMO_EMAIL.' : error.message);
  process.exitCode = 1;
});
