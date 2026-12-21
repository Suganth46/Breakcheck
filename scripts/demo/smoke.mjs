import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createDemoProject } from '../../client/src/demo.js';

export function connect(origin) {
  const url = URL.parse(origin);
  if (!url || url.origin === 'null' || url.username || url.password || url.pathname !== '/'
      || url.search || url.hash || (url.protocol !== 'https:' && !(url.protocol === 'http:'
        && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) {
    throw new Error('Supply an HTTPS API origin or a loopback HTTP origin.');
  }
  return async function request(path, { token, method = 'GET', body } = {}) {
    const health = path === '/health';
    const response = await fetch(url.origin + (health ? '' : '/api') + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(health ? 90000 : 30000),
      headers: {
        ...(body && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`${method} ${path} returned HTTP ${response.status}`);
    if (response.status === 204) return;
    return response.json().catch(() => { throw new Error(`Expected JSON from ${path}. Check the API origin.`); });
  };
}

export async function checkHealth(request) {
  const health = await request('/health');
  if (health.status !== 'ok' || health.database !== 'connected') throw new Error('Database unavailable.');
}

export async function createSample(request, token) {
  const samples = await Promise.all([1, 2].map(async version =>
    JSON.parse(await readFile(new URL(`../../samples/users-v${version}.json`, import.meta.url), 'utf8'))));
  const { project, comparison } = await createDemoProject(request, token, samples);
  const { comparisons } = await request(`/projects/${project.id}/comparisons`, { token });
  const report = comparisons.find(item => item.id === comparison.id)?.result;
  if (report?.summary.breaking !== 1 || report.summary.safe !== 1 || report.impact.affected_clients !== 1
      || !report.changes.some(change => change.type === 'field_removed' && change.field === 'id'
        && change.affected_clients.some(app => app.name === 'Mobile App'))) {
    throw new Error('Expected the saved rename report to affect Mobile App.');
  }
  return project.id;
}

export async function smoke(request) {
  await checkHealth(request);
  const credentials = { email: `smoke-${randomUUID()}@example.test`, password: randomUUID() };
  await request('/auth/register', { method: 'POST', body: { name: 'Smoke Test', ...credentials } });
  const { token } = await request('/auth/login', { method: 'POST', body: credentials });
  if (!token) throw new Error('Login returned no session.');
  try {
    await createSample(request, token);
  } finally {
    // Only the new, randomly named account can reach this point.
    await request('/auth/account', { token, method: 'DELETE',
      body: { current_password: credentials.password, delete_owned_projects: true } });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await smoke(connect(process.argv[2] || process.env.BREAKCHECK_URL));
    console.log('PASS: health, register, login, two uploads, saved comparison, Mobile App affected, cleanup.');
  } catch (error) {
    console.error('Smoke test failed:', error.message);
    process.exitCode = 1;
  }
}
