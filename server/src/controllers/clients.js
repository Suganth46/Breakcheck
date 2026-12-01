import { findLatestSpec } from '../services/specs.js';
import { buildUsageOptions } from '../services/usageOptions.js';
import { findClients, removeClient, saveClient } from '../services/clients.js';
import { validateClient } from '../services/validateClient.js';

export async function createClient(req, res) {
  const details = validateClient(req.body);
  const client = await saveClient(req.project.id, req.user.id, details);
  res.status(201).json({ client });
}

export async function listClients(req, res) {
  const clients = await findClients(req.project.id, req.user.id);
  res.json({ clients });
}

export async function getClient(req, res) {
  const [client] = await findClients(req.project.id, req.user.id, req.clientId);
  if (!client) throw Object.assign(new Error('Not Found'), { status: 404 });
  res.json({ client });
}

export async function updateClient(req, res) {
  const details = validateClient(req.body, true);
  const client = await saveClient(req.project.id, req.user.id, details, req.clientId);
  res.json({ client });
}

export async function deleteClient(req, res) {
  await removeClient(req.project.id, req.user.id, req.clientId);
  res.status(204).end();
}

export async function getUsageOptions(req, res) {
  const spec = await findLatestSpec(req.project.id, req.user.id);
  res.json(spec ? { spec: { id: spec.id, version: spec.version }, endpoints: buildUsageOptions(spec.content) }
    : { spec: null, endpoints: [] });
}
