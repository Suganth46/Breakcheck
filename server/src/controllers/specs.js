import { pool } from '../config/db.js';
import { download } from '@breakcheck/input/download';
import { parseOpenApiInput } from '@breakcheck/input';
import { renameSpec, removeSpec, findSpecById, findSpecsByProject, insertSpec } from '../services/specs.js';

export async function importUrl(req, res) {
  const { version, url } = req.body;
  if (!version.trim() || version.length > 100 || url.length > 2048 || !/^https?:\/\//i.test(url)) {
    throw Object.assign(new Error('Provide a version and public HTTP or HTTPS URL.'), { status:400, expose:true });
  }
  let content;
  try {
    content = (await download(url, { allowHttp:true })).toString('utf8');
  } catch {
    console.warn(JSON.stringify({ event:'spec.fetch_failed', project:req.project.id, requestId:req.id }));
    throw Object.assign(new Error('Import failed. Check the public address, redirects and 2 MB size limit.'), { status:400, expose:true });
  }
  const spec = await insertSpec(req.project.id, req.user.id, version.trim(), parseOpenApiInput(content));
  await pool.query('UPDATE projects SET spec_url = $1 WHERE id = $2', [url, req.project.id]);
  res.status(201).json({ spec });
}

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
    req.project.id, req.user.id, version.trim(), parseOpenApiInput(content),
  );
  res.status(201).json({ spec });
}

export async function listSpecs(req, res) {
  const specs = await findSpecsByProject(req.project.id, req.user.id);
  res.json({ specs });
}

function parseSpecId(value) {
  const specId = Number(value);
  if (!/^[1-9]\d*$/.test(value) || !Number.isInteger(specId)
      || specId > 2147483647) {
    throw Object.assign(new Error('Invalid spec ID'), { status: 400, expose: true });
  }
  return specId;
}

export async function getSpec(req, res) {
  const specId = parseSpecId(req.params.specId);
  const spec = await findSpecById(req.project.id, req.user.id, specId);
  if (!spec) throw Object.assign(new Error('Not Found'), { status: 404 });
  res.json({ spec });
}

export async function updateSpec(req, res) {
  const specId = parseSpecId(req.params.specId);
  const { version } = req.body ?? {};
  if (typeof version !== 'string' || !version.trim() || version.trim().length > 100 || version.includes('\u0000')) {
    throw Object.assign(new Error('Version must contain 1 to 100 characters without null characters'), { status: 400, expose: true });
  }
  const spec = await renameSpec(req.project.id, req.user.id, specId, version.trim());
  res.json({ spec });
}

export async function deleteSpec(req, res) {
  await removeSpec(req.project.id, req.user.id, parseSpecId(req.params.specId));
  res.status(204).end();
}
