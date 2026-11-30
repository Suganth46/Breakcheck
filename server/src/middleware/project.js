import { findProjectByOwner } from '../services/projects.js';

export async function requireOwnedProject(req, res, next) {
  const projectId = Number(req.params.id);

  if (!/^[1-9]\d*$/.test(req.params.id) || !Number.isInteger(projectId)
      || projectId > 2147483647) {
    throw Object.assign(new Error('Invalid project ID'), { status: 400, expose: true });
  }

  const project = await findProjectByOwner(projectId, req.user.id);
  if (!project) throw Object.assign(new Error('Not Found'), { status: 404 });

  req.project = project;
  next();
}
