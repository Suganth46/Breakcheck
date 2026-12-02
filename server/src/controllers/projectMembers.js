import {
  addProjectMember, findProjectMembers, removeProjectMember, updateProjectMember,
} from '../services/projects.js';

function validateRole(role) {
  if (!['editor', 'viewer'].includes(role)) {
    throw Object.assign(new Error('role must be editor or viewer'), {
      status: 400, expose: true,
    });
  }
}

export async function listMembers(req, res) {
  const members = await findProjectMembers(req.project.id, req.user.id);
  res.json({ members });
}

export async function addMember(req, res) {
  const { email, role } = req.body ?? {};
  if (typeof email !== 'string' || email.trim().length > 254
      || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    throw Object.assign(new Error('A valid email address is required'), {
      status: 400, expose: true,
    });
  }
  validateRole(role);
  const member = await addProjectMember(
    req.project.id, req.user.id, email.trim().toLowerCase(), role,
  );
  res.status(201).json({ member });
}

export async function updateMember(req, res) {
  const { role } = req.body ?? {};
  validateRole(role);
  const member = await updateProjectMember(
    req.project.id, req.user.id, req.memberId, role,
  );
  res.json({ member });
}

export async function removeMember(req, res) {
  await removeProjectMember(req.project.id, req.user.id, req.memberId);
  res.status(204).end();
}
