import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const repository = 'Suganth46/Breakcheck';
const topics = [
  'openapi', 'api', 'breaking-changes', 'nodejs', 'express',
  'postgresql', 'react', 'docker', 'github-actions',
];
const checkName = 'Tests and Docker builds';
const rulesetName = 'Require CI on main';

function github(path, method = 'GET', body) {
  const args = ['api', '--hostname', 'github.com', '--method', method, `repos/${repository}${path}`];
  if (body) args.push('--input', '-');
  return JSON.parse(execFileSync('gh', args, {
    input: JSON.stringify(body), encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'],
  }));
}

// Only plan additions. Keep existing topics, custom descriptions and other rules.
function planSettings(api) {
  const changes = [];
  const repo = api('');
  if (!repo.description?.trim()) {
    changes.push(['', 'PATCH', {
      description: 'Detect breaking OpenAPI changes and identify affected client apps before merging.',
    }]);
  }
  const names = [...new Set([...repo.topics, ...topics])];
  if (names.length > 20) throw new Error('Adding these topics would exceed GitHub’s 20-topic limit.');
  if (names.length > repo.topics.length) changes.push(['/topics', 'PUT', { names }]);

  const { check_runs } = api('/commits/main/check-runs');
  const job = check_runs.find(run => run.name === checkName && run.app?.slug === 'github-actions');
  if (!job?.app.id) throw new Error(`Run CI on main first. Missing GitHub Actions check “${checkName}”.`);

  const required = api('/rules/branches/main').some(rule =>
    rule.type === 'required_status_checks' && rule.parameters.required_status_checks.some(
      check => check.context === checkName && check.integration_id === job.app.id,
    ),
  );
  if (!required) {
    if (api('/rulesets').some(rule => rule.name === rulesetName)) {
      throw new Error(`Review the existing “${rulesetName}” ruleset. Its required check is inactive or different.`);
    }
    changes.push(['/rulesets', 'POST', {
      name: rulesetName,
      target: 'branch',
      enforcement: 'active',
      conditions: { ref_name: { include: ['refs/heads/main'], exclude: [] } },
      rules: [{
        type: 'required_status_checks',
        parameters: {
          strict_required_status_checks_policy: false,
          required_status_checks: [{ context: checkName, integration_id: job.app.id }],
        },
      }],
    }]);
  }
  return changes;
}

export function configure(api, apply) {
  const changes = planSettings(api);
  if (!apply || changes.length === 0) return changes;
  for (const change of changes) api(...change);
  if (planSettings(api).length) throw new Error('Settings are still pending. Check GitHub before retrying.');
  return [];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2);
    if (args.length && (args.length !== 1 || args[0] !== '--apply')) {
      throw new Error('Usage: node scripts/configure-repository.mjs [--apply]');
    }
    const pending = configure(github, args[0] === '--apply');
    console.log(repository);
    if (pending.length) console.log('Preview only', JSON.stringify(pending, null, 2));
    else console.log(`Verified the description, topics and required “${checkName}” check on main.`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
