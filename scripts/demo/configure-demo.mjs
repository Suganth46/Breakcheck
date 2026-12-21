import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { runCheck } from '../check-api.mjs';
import { connect, checkHealth, createSample } from './smoke.mjs';

const repo = 'Suganth46/Breakcheck';
const origin = 'https://breakcheck-api.onrender.com';
const site = 'https://breakcheck.netlify.app';
const candidate = 'samples/users-v1.json';

function github(args, input) {
  const command = args[0] === 'repo'
    ? [args[0], args[1], repo, ...args.slice(2)]
    : [...args, '--repo', repo];
  return execFileSync('gh', command, {
    input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'],
  }).trim();
}

export async function checkPolicy(key, url = origin) {
  for (const version of [1, 2]) {
    const spec = fileURLToPath(new URL(`../../samples/users-v${version}.json`, import.meta.url));
    const result = await runCheck({ BREAKCHECK_URL: url, BREAKCHECK_API_KEY: key, BREAKCHECK_SPEC: spec });
    if (result !== version - 1) throw new Error(`Unexpected CI result for v${version}.`);
  }
}

export async function configureDemo(gh, request, showLogin, verify = checkPolicy) {
  // Check access before creating a permanent account. Never print variable values or keys.
  const variables = JSON.parse(gh(['variable', 'list', '--json', 'name,value']));
  const secrets = JSON.parse(gh(['secret', 'list', '--json', 'name']));
  const get = name => variables.find(item => item.name === name)?.value;
  if (get('BREAKCHECK_FROM') || (get('BREAKCHECK_SPEC_PATH') && get('BREAKCHECK_SPEC_PATH') !== candidate)
      || (get('BREAKCHECK_URL') && get('BREAKCHECK_URL') !== origin)) {
    throw new Error('Review existing BreakCheck variables before connecting the demo.');
  }
  const homepage = gh(['repo', 'view', '--json', 'homepageUrl', '--jq', '.homepageUrl']);
  if (homepage && homepage !== site) throw new Error('Review the existing homepage before changing it.');
  await checkHealth(request);
  if (!homepage) gh(['repo', 'edit', '--homepage', site]);
  if (get('BREAKCHECK_SPEC_PATH') !== candidate) gh(['variable', 'set', 'BREAKCHECK_SPEC_PATH', '--body', candidate]);

  if (!secrets.some(item => item.name === 'BREAKCHECK_API_KEY')) {
    const credentials = { email: `ci-${randomUUID()}@example.test`, password: randomUUID() };
    await request('/auth/register', { method: 'POST', body: { ...credentials, name: 'BreakCheck CI' } });
    showLogin(credentials);
    const { token } = await request('/auth/login', { method: 'POST', body: credentials });
    const id = await createSample(request, token);
    const path = `/projects/${id}/keys`;
    const key = await request(path, { token, method: 'POST', body: { label: repo } });
    try {
      await verify(key.key);
      gh(['secret', 'set', 'BREAKCHECK_API_KEY'], key.key);
    } catch (error) {
      await request(path, { token, method: 'DELETE', body: { key_id: key.id } });
      throw error;
    }
  }
  // Enable the job last so a partially configured check cannot block new PRs.
  if (get('BREAKCHECK_URL') !== origin) gh(['variable', 'set', 'BREAKCHECK_URL', '--body', origin]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv[2] !== '--apply' || !process.stdout.isTTY) {
      throw new Error('Run node scripts/demo/configure-demo.mjs --apply in a private interactive terminal.');
    }
    await configureDemo(github, connect(origin), ({ email, password }) => {
      console.log('Save this private CI owner login in your password manager now.');
      console.log(`Email: ${email}\nPassword: ${password}`);
    });
    console.log('Demo settings configured.');
    github(['workflow', 'run', 'breakcheck.yml', '--ref', 'main']);
    console.log('Started the BreakCheck workflow on main. Check API compatibility in Actions.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
