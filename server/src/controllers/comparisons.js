import { createComparison, findComparisonsByProject } from '../services/comparisons.js';
import { notifyAffectedOwners } from '../services/ownerNotifications.js';

export async function compareVersions(req, res) {
  const { from, to } = req.body ?? {};
  if (![from, to].every(id => Number.isInteger(id) && id > 0 && id <= 2147483647)) {
    throw Object.assign(new Error('from and to must be positive integer spec IDs'), {
      status: 400,
      expose: true,
    });
  }

  if (from === to) {
    throw Object.assign(new Error('from and to must be different spec IDs'), {
      status: 400, expose: true,
    });
  }

  const comparison = await createComparison(req.project.id, req.user.id, from, to);
  const notifications = await notifyAffectedOwners(comparison);
  if (notifications.status === 'failed') {
    console.error(`Owner notifications failed for comparison ${comparison.id}: ${notifications.reason}`);
  }
  res.status(201).json({ comparison, notifications });
}

export async function listComparisons(req, res) {
  const comparisons = await findComparisonsByProject(req.project.id, req.user.id);
  res.json({ comparisons });
}
