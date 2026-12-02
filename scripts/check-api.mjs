import { validateOpenApi } from '../server/src/services/openapi.mjs';
import { readFile, appendFile, stat } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

function invalidReport() { throw new Error('BreakCheck returned an invalid report.'); }

function validatePolicy(failOn) {
  if (!['affected', 'breaking'].includes(failOn)) {
    throw new Error('fail-on must be affected or breaking.');
  }
  return failOn;
}

export function evaluateReport(report, failOn = 'affected') {
  validatePolicy(failOn);
  const result = report?.result;
  if (!result || !Array.isArray(result.changes) || !result.summary) invalidReport();
  const counts = { total: result.changes.length, breaking: 0, safe: 0 };
  const affected = new Map();
  for (const change of result.changes) {
    if (!['breaking', 'safe'].includes(change?.severity)
        || typeof change.method !== 'string' || typeof change.path !== 'string'
        || typeof change.message !== 'string' || !Array.isArray(change.affected_clients)) invalidReport();
    counts[change.severity]++;
    for (const client of change.affected_clients) {
      if (!Number.isInteger(client?.id) || client.id < 1
          || !['name', 'owner_name', 'owner_contact'].every(field => typeof client[field] === 'string')) invalidReport();
      if (change.severity === 'breaking') affected.set(client.id, client);
    }
  }
  for (const name of ['total', 'breaking', 'safe']) {
    if (result.summary[name] !== counts[name]) invalidReport();
  }
  return { counts, clients: [...affected.values()], failOn, failed: failOn === 'breaking' ? counts.breaking > 0 : affected.size > 0 };
}

function escapeMarkdown(value) {
  return String(value).replace(/[\r\n]+/g, ' ').replace(/&/g, '&amp;')
    .replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/([\\`*_{}\[\]()#+.!|~-])/g, '\\$1');
}

export function renderSummary(report, decision) {
  const strict = decision.failOn === 'breaking';
  const outcome = strict
    ? (decision.failed ? 'Failed: breaking changes detected.' : 'Passed: no breaking changes detected.')
    : (decision.failed ? 'Failed: breaking changes affect registered apps.' : 'Passed: no breaking changes matched registered app usage.');
  const lines = ['## BreakCheck', '', `**${outcome}**`, '',
    `Policy (fail-on): **${decision.failOn}** — ${strict ? 'fail on any breaking change.' : 'fail on breaking changes affecting registered apps.'}`, '',
    `Changes: ${decision.counts.breaking} breaking, ${decision.counts.safe} safe.`, ''];
  if (decision.counts.breaking && !decision.failed) {
    lines.push('Breaking changes exist without matched app usage. This is not proof of compatibility.', '');
  }
  if (decision.clients.length) {
    lines.push('### Affected apps', '', '| App | Owner | Contact |', '| --- | --- | --- |');
    for (const client of decision.clients) lines.push(`| ${escapeMarkdown(client.name)} | ${escapeMarkdown(client.owner_name)} | ${escapeMarkdown(client.owner_contact)} |`);
  }
  if (decision.failed) {
    lines.push('', strict ? '### Breaking changes' : '### Breaking changes affecting apps', '');
    for (const change of report.result.changes) {
      if (change.severity === 'breaking' && (strict || change.affected_clients.length)) {
        lines.push(`- ${escapeMarkdown(change.method)} ${escapeMarkdown(change.path)}: ${escapeMarkdown(change.message)} (${change.affected_clients.map(client => escapeMarkdown(client.name)).join(', ') || 'No matched app usage'})`);
      }
    }
  }
  return lines.join('\n') + '\n';
}

export async function runCheck(env = process.env, args = []) {
  const key = env.BREAKCHECK_API_KEY;
  const redact = value => key ? value.split(key).join('[REDACTED]').split(escapeMarkdown(key)).join('[REDACTED]') : value;
  async function publish(summary) {
    const output = redact(summary);
    console.log(output);
    if (env.GITHUB_STEP_SUMMARY) await appendFile(env.GITHUB_STEP_SUMMARY, output);
  }
  try {
    if (args.length && (args.length !== 2 || args[0] !== '--fail-on')) {
      throw new Error('Usage: node scripts/check-api.mjs [--fail-on affected|breaking]');
    }
    const failOn = validatePolicy(args.length ? args[1] : (env.BREAKCHECK_FAIL_ON ?? 'affected'));
    if (!key || !/^bc_[a-f0-9]{64}$/.test(key)) throw new Error('Set BREAKCHECK_API_KEY to a project API key in GitHub Secrets.');
    if (!env.BREAKCHECK_URL) throw new Error('Set BREAKCHECK_URL to your deployed BreakCheck origin.');
    let url;
    try { url = new URL(env.BREAKCHECK_URL); } catch { throw new Error('BREAKCHECK_URL must be a valid origin URL.'); }
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.username || url.password || url.search || url.hash || url.pathname !== '/'
        || (url.protocol !== 'https:' && !(url.protocol === 'http:' && local))) {
      throw new Error('BREAKCHECK_URL must be an HTTPS origin (HTTP is allowed only on loopback for local testing).');
    }
    if (!env.BREAKCHECK_SPEC) throw new Error('Set BREAKCHECK_SPEC to the candidate OpenAPI JSON or YAML file.');
    if ((await stat(env.BREAKCHECK_SPEC)).size > 2 * 1024 * 1024) throw new Error('Candidate spec exceeds 2 MB.');
    let content;
    const source = await readFile(env.BREAKCHECK_SPEC, 'utf8');
    if (/\.(?:yaml|yml)$/i.test(env.BREAKCHECK_SPEC)) {
      content = source;
    } else {
      try { content = JSON.parse(source); }
      catch { throw new Error('Candidate spec could not be read as JSON.'); }
      validateOpenApi(content);
    }
    const body = { content };
    if (env.BREAKCHECK_FROM) {
      const from = Number(env.BREAKCHECK_FROM);
      if (!/^[1-9]\d*$/.test(env.BREAKCHECK_FROM) || !Number.isInteger(from) || from > 2147483647) throw new Error('BREAKCHECK_FROM must be a positive saved spec ID.');
      body.from = from;
    }
    const payload = JSON.stringify(body);
    if (Buffer.byteLength(payload) > 2 * 1024 * 1024) throw new Error('CI request exceeds 2 MB.');
    let response;
    try {
      response = await fetch(new URL('/api/ci/check', url), {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: payload,
      });
    } catch { throw new Error('Could not reach BreakCheck (network failure, redirect, or 30-second timeout).'); }
    if (!response.ok) throw new Error(`BreakCheck request failed with HTTP ${response.status}.`);
    let report;
    try { report = await response.json(); } catch { invalidReport(); }
    const decision = evaluateReport(report, failOn);
    await publish(renderSummary(report, decision));
    return decision.failed ? 1 : 0;
  } catch (error) {
    // Do not echo file contents, HTTP error bodies, URLs, or credentials.
    const message = ['ENOENT', 'EACCES', 'EISDIR'].includes(error.code) ? 'Could not read the candidate file or write the job summary.' : error.message;
    try { await publish(`## BreakCheck\n\n**Check failed:** ${escapeMarkdown(message)}\n`); }
    catch { console.error('BreakCheck failed to write the job summary.'); }
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await runCheck(process.env, process.argv.slice(2));
}
