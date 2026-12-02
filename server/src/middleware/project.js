import { findProjectAccess } from '../services/projects.js';

export async function requireProjectAccess(req, res, next) {
  const projectId = Number(req.params.id);

  if (!/^[1-9]\d*$/.test(req.params.id) || !Number.isInteger(projectId)
      || projectId > 2147483647) {
    throw Object.assign(new Error('Invalid project ID'), { status: 400, expose: true });
  }

  const project = await findProjectAccess(projectId, req.user.id);
  if (!project) throw Object.assign(new Error('Not Found'), { status: 404 });

  req.project = project;
  next();
}

const roleRank = { viewer: 0, editor: 1, owner: 2 };

export function requireProjectRole(minimumRole) {
  return (req, res, next) => {
    if (!req.project || !(roleRank[req.project.role] >= roleRank[minimumRole])) {
      throw Object.assign(new Error('Forbidden'), { status: 403 });
    }
    next();
  };
}
