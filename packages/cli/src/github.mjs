// Both the standalone CLI and the dependency-free hosted runner use this file.
const maxAnnotations = 10;

function shorten(text) {
  return text.length > 240 ? text.slice(0, 239) + '…' : text;
}

export function escapeMarkdown(text) {
  return shorten(text).replace(/[\r\n]+/g, ' ').replace(/&/g, '&amp;')
    .replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/([\\`*_{}\[\]()#+.!|~-])/g, '\\$1');
}

export function formatCounts({ breaking, warning = 0, safe }) {
  return `${breaking} breaking, ${warning} ${warning === 1 ? 'warning' : 'warnings'}, ${safe} safe`;
}

// A warning can match registered usage without being a breaking change.
export function effectivePolicy(report, policy) {
  if (policy !== 'review') return policy;
  return report.coverage?.length && report.coverage.every(row => row.fresh === true)
    ? 'affected' : 'breaking';
}

export function failsPolicy(change, failOn) {
  if (failOn === 'never' || change.severity === 'safe') return false;
  if (change.severity === 'warning') return failOn === 'warning';
  return failOn !== 'affected' || change.affected_clients?.length > 0;
}

// Failures come first so the cap cannot hide them behind safe changes.
function groupChanges(changes, failOn) {
  const errors = [];
  const warnings = [];
  const safe = [];
  const advisory = [];
  for (const change of changes) {
    if (change.severity === 'safe') safe.push(change);
    else if (change.severity === 'warning') advisory.push(change);
    else if (failsPolicy(change, failOn)) errors.push(change);
    else warnings.push(change);
  }
  // Keep breaking changes ahead of warnings even when both fail the policy.
  if (failOn === 'warning') return { errors: errors.concat(advisory), warnings, safe };
  return { errors, warnings: warnings.concat(advisory), safe };
}

function testLink({ repository, commit, file, line, test }) {
  const label = escapeMarkdown(test + ' (' + file + ':' + line + ')');
  return repository && commit
    ? `[${label}](https://github.com/${repository}/blob/${commit}/${file}#L${line})`
    : label + ' (revision unavailable)';
}

function replayLines(replay, limit) {
  const lines = ['### Consumer replay', '', 'Supplied results · unverified · advisory only', ''];
  if (replay.mismatch) return [...lines, 'Unusable evidence — spec digests do not match.', ''];
  if (replay.unusable) lines.push(`${replay.unusable} unrelated or stale results ignored.`, '');
  lines.push('| App | Response and test | Baseline | Candidate | Outcome |', '| --- | --- | --- | --- | --- |');
  for (const row of replay.rows.slice(0, limit)) {
    const client = escapeMarkdown(row.client);
    if (row.verdict === 'untested') {
      lines.push(`| ${client} | — | — | — | Untested |`);
      continue;
    }
    const response = escapeMarkdown([row.method, row.path, row.status, row.mediaType].join(' '));
    const outcome = { regression:'New failure', passed:'Both passed', inconclusive:'Inconclusive' }[row.verdict];
    lines.push(`| ${client} | ${response} · ${testLink(row.source)} | ${row.before} | ${row.after} | ${outcome} |`);
  }
  if (replay.rows.length > limit) lines.push('', 'Further replay rows omitted. Check the full report.');
  return [...lines, ''];
}

function testLinks(change, full) {
  const links = new Set();
  for (const client of change.affected_clients ?? []) {
    for (const { source } of client.field_usage ?? []) {
      if (!source) continue;
      links.add(testLink(source));
      if (!full && links.size === 2) break;
    }
    if (!full && links.size === 2) break;
  }
  return links.size ? ' · Test coverage — ' + [...links].join(', ') : '';
}

export function renderSummary({ result }, decision, { full = false } = {}) {
  const maxChanges = full ? Infinity : 20;
  const maxApps = full ? Infinity : 10;
  const { failOn, failed, clients } = decision;
  const { errors, warnings, safe } = groupChanges(result.changes, effectivePolicy(result, failOn));
  let outcome;
  if (failOn === 'never') {
    outcome = 'Report only: changes do not fail this check.';
  } else if (failOn === 'warning') {
    outcome = failed ? 'Failed: warnings or breaking changes detected.' : 'Passed: no warnings or breaking changes detected.';
  } else if (failOn === 'review') {
    outcome = failed ? 'Review required: a breaking change matched usage or coverage is incomplete.'
      : 'Passed: no breaking change requires review.';
  } else if (failOn === 'breaking') {
    outcome = failed ? 'Failed: breaking changes detected.' : 'Passed: no breaking changes detected.';
  } else {
    outcome = failed ? 'Failed: breaking changes affect registered apps.' : 'Passed: no breaking changes matched registered app usage.';
  }
  const lines = ['## BreakCheck', '', `**${outcome}**`, '',
    `Policy (fail-on): **${failOn}**`, '',
    `Changes: ${formatCounts(result.summary)}.`, ''];
  if (failOn === 'affected' && warnings.some(change => change.severity === 'breaking')) {
    lines.push('Breaking changes exist without matched app usage. This is not proof of compatibility.', '');
  }
  if (result.coverage) {
    lines.push('### Client coverage (30-day review window)', '');
    if (!result.coverage.length) lines.push('Unknown coverage — no registered clients.');
    for (const row of result.coverage.slice(0, maxApps)) {
      const state = row.state === 'reviewed' ? 'reviewed, no match' : row.state;
      const label = row.state === 'matched' && !row.fresh ? 'matched, stale or unverified' : state;
      lines.push('- ' + escapeMarkdown(row.name) + ' — ' + label + ' · ' +
        escapeMarkdown([row.source, row.revision, row.verified_at].filter(Boolean).join(' ')));
    }
    if (result.coverage.length > maxApps) lines.push('Further clients omitted. Check the full report.');
    lines.push('');
  }
  if (result.usage?.base) {
    lines.push('Enforced usage from PR base `' + result.usage.base + '`.', '');
    if (result.usage.proposedChanges) lines.push('**Usage edits proposed.** Review them separately. They did not affect this decision.', '');
  }
  if (result.replay) lines.push(...replayLines(result.replay, maxApps));
  if (result.changes.length) {
    lines.push('| Severity | Operation | Change |', '| --- | --- | --- |');
    const rows = [...errors, ...warnings, ...safe].slice(0, maxChanges);
    for (const change of rows) {
      const operation = `${change.method} ${change.path}`;
      const detail = change.message.startsWith(operation + ' ')
        ? change.message.slice(operation.length + 1) : change.message;
      const variant = [change.status, change.mediaType].filter(Boolean).join(' ');
      let impact = '';
      if (change.severity !== 'safe' && change.affected_clients) {
        const names = change.affected_clients.slice(0, maxApps).map(app => app.name);
        const extra = change.affected_clients.length - names.length;
        const more = extra ? ` and ${extra} more` : '';
        impact = names.length ? ` (${escapeMarkdown(names.join(', '))}${more})` : ' (No matched app usage)';
      }
      lines.push(`| ${change.severity} | ${escapeMarkdown(variant ? operation + " · " + variant : operation)} | ${escapeMarkdown(detail)}${impact}${testLinks(change, full)} |`);
    }
    lines.push('');
    if (result.changes.length > maxChanges) lines.push(`Change rows omitted: ${result.changes.length - maxChanges}.`, '');
    const omitted = errors.length + warnings.length - maxAnnotations;
    if (!full && omitted > 0) lines.push(`Annotations omitted: ${omitted}.`, '');
  }
  if (clients.length) {
    lines.push('### Affected apps', '', '| App | Owner | Contact |', '| --- | --- | --- |');
    for (const client of clients.slice(0, maxApps)) {
      lines.push(`| ${escapeMarkdown(client.name)} | ${escapeMarkdown(client.owner_name)} | ${escapeMarkdown(client.owner_contact)} |`);
    }
    if (clients.length > maxApps) lines.push('', `App rows omitted: ${clients.length - maxApps}.`);
  }
  return lines.join('\n') + '\n';
}

function escapeCommand(value) {
  return value.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
}

// Use the surviving operation as the anchor, including for removed fields.
// An absent or ambiguous endpoint gets a file-only annotation.
function operationLine(lines, { path, method }) {
  if (lines.length === 1 && lines[0].includes(JSON.stringify(path) + ':')) return 1;
  const keys = [JSON.stringify(path), "'" + path.replaceAll("'", "''") + "'", path];
  let index = -1;
  for (const [i, raw] of lines.entries()) {
    const line = raw.trimStart();
    if (!keys.some(key => line.startsWith(key) && line.slice(key.length).trimStart().startsWith(':'))) continue;
    if (index !== -1) return;
    index = i;
  }
  if (index < 0) return;
  const indent = lines[index].search(/\S/);
  for (let i = index + 1; i < lines.length; i++) {
    const depth = lines[i].search(/\S/);
    if (depth < 0 || lines[i].trimStart().startsWith('#')) continue;
    if (depth <= indent) break;
    const match = /^\s*["']?([a-z]+)["']?\s*:/.exec(lines[i]);
    if (match?.[1] === method.toLowerCase()) return i + 1;
  }
  return index + 1;
}

export function annotations(result, failOn, file, source) {
  const { errors, warnings } = groupChanges(result.changes, effectivePolicy(result, failOn));
  if (!errors.length && !warnings.length) return [];
  const lines = source.trimEnd().split(/\r\n?|\n/);
  const path = escapeCommand(file).replaceAll(':', '%3A').replaceAll(',', '%2C');
  return [...errors, ...warnings].slice(0, maxAnnotations).map((change, index) => {
    const level = index < errors.length ? 'error' : 'warning';
    const line = operationLine(lines, change);
    const location = line ? `file=${path},line=${line}` : `file=${path}`;
    return `::${level} ${location}::${escapeCommand(shorten(change.message))}`;
  });
}
