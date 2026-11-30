import { findProjectsByUser, insertProject } from '../services/projects.js';

export async function createProject(req, res) {
  const { name } = req.body ?? {};

  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) {
    throw Object.assign(new Error('Project name must contain 1 to 100 characters'), {
      status: 400,
      expose: true,
    });
  }

  const project = await insertProject(req.user.id, name.trim());
  res.status(201).json({ project });
}

export async function listProjects(req, res) {
  const projects = await findProjectsByUser(req.user.id);
  res.json({ projects });
}
