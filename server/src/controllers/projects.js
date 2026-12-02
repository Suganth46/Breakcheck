import { renameProject, removeProject, setProjectBaseline, findProjectsByUser, insertProject } from '../services/projects.js';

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

export async function updateBaseline(req, res) {
  const { spec_id: specId } = req.body ?? {};
  if (!Number.isInteger(specId) || specId < 1 || specId > 2147483647) {
    throw Object.assign(new Error('spec_id must be a positive integer'), { status: 400, expose: true });
  }
  const project = await setProjectBaseline(req.project.id, req.user.id, specId);
  res.json({ project });
}

export async function updateProject(req, res) {
  const { name } = req.body ?? {};
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100 || name.includes('\u0000')) {
    throw Object.assign(new Error('Project name must contain 1 to 100 characters without null characters'), { status: 400, expose: true });
  }
  const project = await renameProject(req.project.id, req.user.id, name.trim());
  res.json({ project });
}

export async function deleteProject(req, res) {
  await removeProject(req.project.id, req.user.id);
  res.status(204).end();
}
