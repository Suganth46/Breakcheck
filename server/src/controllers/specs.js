import { validateOpenApi } from '../services/openapi.js';
import { findSpecsByProject, insertSpec } from '../services/specs.js';

export async function uploadSpec(req, res) {
  const { version, content } = req.body ?? {};

  if (typeof version !== 'string' || !version.trim() || version.trim().length > 100
      || version.includes('\u0000')) {
    throw Object.assign(new Error('Version must contain 1 to 100 characters without null characters'), {
      status: 400,
      expose: true,
    });
  }

  const spec = await insertSpec(
    req.project.id, req.user.id, version.trim(), validateOpenApi(content),
  );
  res.status(201).json({ spec });
}

export async function listSpecs(req, res) {
  const specs = await findSpecsByProject(req.project.id, req.user.id);
  res.json({ specs });
}
