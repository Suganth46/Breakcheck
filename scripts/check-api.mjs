import { annotations, escapeMarkdown, effectivePolicy, failsPolicy, renderSummary } from '../packages/cli/src/github.mjs';
import { validateOpenApi } from '../packages/engine/src/openapi.mjs';
import { readFile, appendFile, stat } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

function invalidReport() { throw new Error('BreakCheck returned an invalid report.'); }

function validatePolicy(failOn) {
  if (!['breaking', 'warning', 'affected', 'review'].includes(failOn)) {
    throw new Error('fail-on must be breaking, warning, affected or review.');
  }
  return failOn;
}

export function evaluateReport(report, failOn = 'breaking') {
  validatePolicy(failOn);
  const result = report?.result;
  if (!result || !Array.isArray(result.changes) || !result.summary) invalidReport();
  const counts = { total: result.changes.length, breaking: 0, warning: 0, safe: 0 };
  const affected = new Map();
  for (const change of result.changes) {
    if (!['breaking', 'warning', 'safe'].includes(change?.severity)
        || typeof change.method !== 'string' || typeof change.path !== 'string'
        || typeof change.message !== 'string' || !Array.isArray(change.affected_clients)) invalidReport();
    counts[change.severity]++;
    for (const client of change.affected_clients) {
      if (!Number.isInteger(client?.id) || client.id < 1
          || !['name', 'owner_name', 'owner_contact'].every(field => typeof client[field] === 'string')) invalidReport();
      if (change.severity !== 'safe') affected.set(client.id, client);
    }
  }
  // Older servers omit the warning count. Only zero is valid in that case.
  const summary = { warning: 0, ...result.summary };
  for (const name of Object.keys(counts)) {
    if (summary[name] !== counts[name]) invalidReport();
  }
  const policy = effectivePolicy(result, failOn);
  const failed = result.changes.some(change => failsPolicy(change, policy));
  return { counts, clients: [...affected.values()], failOn, failed };
}

export { renderSummary };

const pullRequestCommentMarker = '<!-- breakcheck-impact-report -->';

export async function updatePullRequestComment(summary, env, fetchImpl = fetch) {
  const pullNumber = env.BREAKCHECK_PR_NUMBER;
  if (!pullNumber || !env.BREAKCHECK_GITHUB_TOKEN) return null;

  const repository = env.GITHUB_REPOSITORY;
  const token = env.BREAKCHECK_GITHUB_TOKEN;
  if (!/^[1-9]\d*$/.test(pullNumber) || !Number.isSafeInteger(Number(pullNumber))) {
    throw new Error('BREAKCHECK_PR_NUMBER must be a positive pull request number.');
  }
  if (!repository || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    throw new Error('GITHUB_REPOSITORY must identify the current repository.');
  }

  const [owner, name] = repository.split('/');
  const commentsUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/issues/${pullNumber}/comments`;
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
  };
  async function request(url, method, body) {
    let response;
    try {
      response = await fetchImpl(url, {
        method,
        redirect: 'error',
        signal: AbortSignal.timeout(30000),
        headers: { ...headers, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      throw new Error('Could not reach GitHub to update the pull request comment.');
    }
    if (!response.ok) {
      throw new Error(`GitHub API comment request failed with HTTP ${response.status}.`);
    }
    if (method !== 'GET') return null;
    try {
      return await response.json();
    } catch {
      throw new Error('GitHub returned invalid pull request comment data.');
    }
  }

  let existing;
  for (let page = 1; ; page += 1) {
    const comments = await request(`${commentsUrl}?per_page=100&page=${page}`, 'GET');
    if (!Array.isArray(comments)) {
      throw new Error('GitHub returned an invalid pull request comment list.');
    }
    existing = comments.find(comment =>
      comment?.user?.login === 'github-actions[bot]'
      && Number.isSafeInteger(comment.id) && comment.id > 0
      && typeof comment.body === 'string'
      && comment.body.includes(pullRequestCommentMarker));
    if (existing || comments.length < 100) break;
  }

  const url = existing ? `${commentsUrl}/${existing.id}` : commentsUrl;
  await request(url, existing ? 'PATCH' : 'POST', {
    body: `${pullRequestCommentMarker}\n${summary}`,
  });
  return existing ? 'updated' : 'created';
}

export async function runCheck(env = process.env, args = [], fetchImpl = fetch) {
  const key = env.BREAKCHECK_API_KEY;
  const secrets = [key, env.BREAKCHECK_GITHUB_TOKEN].filter(Boolean);
  function redact(value) {
    for (const secret of secrets) {
      value = value.replaceAll(secret, '[REDACTED]').replaceAll(escapeMarkdown(secret), '[REDACTED]');
    }
    return value;
  }
  async function publish(summary) {
    const output = redact(summary);
    console.log(output);
    if (env.GITHUB_STEP_SUMMARY) await appendFile(env.GITHUB_STEP_SUMMARY, output);
    // A missing or read-only token must never change the policy result.
    try {
      await updatePullRequestComment(output, env, fetchImpl);
    } catch {
      console.warn('BreakCheck could not update the optional PR comment. See the job summary.');
    }
  }
  try {
    if (args.length && (args.length !== 2 || args[0] !== '--fail-on')) {
      throw new Error('Usage: node scripts/check-api.mjs [--fail-on breaking|warning|affected|review]');
    }
    const failOn = validatePolicy(args.length ? args[1] : (env.BREAKCHECK_FAIL_ON ?? 'breaking'));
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
    let dashboard;
    if (env.BREAKCHECK_PR_NUMBER && env.BREAKCHECK_DASHBOARD_URL) {
      dashboard = new URL(env.BREAKCHECK_DASHBOARD_URL);
      if (dashboard.protocol !== 'https:' || dashboard.href !== dashboard.origin + '/') {
        throw new Error('Expected an HTTPS dashboard origin.');
      }
      body.save_report = true;
    }
    if (env.BREAKCHECK_FROM) {
      const from = Number(env.BREAKCHECK_FROM);
      if (!/^[1-9]\d*$/.test(env.BREAKCHECK_FROM) || !Number.isInteger(from) || from > 2147483647) throw new Error('BREAKCHECK_FROM must be a positive saved spec ID.');
      body.from = from;
    }
    const payload = JSON.stringify(body);
    if (Buffer.byteLength(payload) > 2 * 1024 * 1024) throw new Error('CI request exceeds 2 MB.');
    let response;
    try {
      response = await fetchImpl(new URL('/api/ci/check', url), {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(90000),
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: payload,
      });
    } catch { throw new Error('Could not reach BreakCheck (network failure, redirect, or 90-second timeout).'); }
    if (!response.ok) throw new Error(`BreakCheck request failed with HTTP ${response.status}.`);
    let report;
    try { report = await response.json(); } catch { invalidReport(); }
    const decision = evaluateReport(report, failOn);
    let summary = renderSummary(report, decision);
    if (dashboard && Number.isInteger(report.project_id) && Number.isInteger(report.comparison_id)) {
      summary += `\n[View full comparison](${dashboard.origin}/projects/${report.project_id}?tab=compare&report=${report.comparison_id})\n`;
    }
    await publish(summary);
    if (env.GITHUB_STEP_SUMMARY || env.GITHUB_ACTIONS === 'true') {
      const file = env.BREAKCHECK_SPEC_PATH || env.BREAKCHECK_SPEC;
      for (const command of annotations(report.result, failOn, file, source)) console.log(redact(command));
    }
    return decision.failed ? 1 : 0;
  } catch (error) {
    // Do not echo file contents, HTTP error bodies, URLs, or credentials.
    const message = ['ENOENT', 'EACCES', 'EISDIR'].includes(error.code) ? 'Could not read the candidate file or write the job summary.' : error.message;
    const summary = `## BreakCheck\n\n**Check failed:** ${escapeMarkdown(message)}\n`;
    try { await publish(summary); }
    catch { console.error('BreakCheck failed to write the job summary.'); }
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await runCheck(process.env, process.argv.slice(2));
}
