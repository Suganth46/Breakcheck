import { getKeys, issueKey, revokeKey } from '../controllers/apiKeys.js';
import { Router } from 'express';
import { updateProject, deleteProject, updateBaseline, createProject, listProjects } from '../controllers/projects.js';
import { authenticate } from '../middleware/auth.js';
import { requireOwnedProject } from '../middleware/project.js';
import { validateBody } from '../middleware/validateBody.js';
import { updateSpec, deleteSpec, getSpec, listSpecs, uploadSpec } from '../controllers/specs.js';
import { compareVersions, listComparisons } from '../controllers/comparisons.js';
import { clientsRouter } from './clients.js';

export const projectsRouter = Router();
projectsRouter.use(authenticate);
projectsRouter.post('/', validateBody({ properties: { name: 'string' }, required: ['name'] }), createProject);
projectsRouter.get('/', listProjects);
projectsRouter.post('/:id/specs', requireOwnedProject,
  validateBody({ properties: { version: 'string', content: ['object', 'string'] }, required: ['version', 'content'] }), uploadSpec);
projectsRouter.get('/:id/specs', requireOwnedProject, listSpecs);
projectsRouter.get('/:id/specs/:specId', requireOwnedProject, getSpec);
projectsRouter.post('/:id/comparisons', requireOwnedProject,
  validateBody({ properties: { from: 'integer', to: 'integer' }, required: ['from', 'to'] }), compareVersions);
projectsRouter.get('/:id/comparisons', requireOwnedProject, listComparisons);
projectsRouter.use('/:id/clients', requireOwnedProject, clientsRouter);

projectsRouter.post('/:id/keys', requireOwnedProject,
  validateBody({ properties: { label: ['string', 'null'] } }), issueKey);
projectsRouter.delete('/:id/keys', requireOwnedProject,
  validateBody({ properties: { key_id: 'integer' }, required: ['key_id'] }), revokeKey);

projectsRouter.put('/:id/baseline', requireOwnedProject,
  validateBody({ properties: { spec_id: 'integer' }, required: ['spec_id'] }), updateBaseline);

projectsRouter.patch('/:id', requireOwnedProject,
  validateBody({ properties: { name: 'string' }, required: ['name'] }), updateProject);
projectsRouter.delete('/:id', requireOwnedProject, deleteProject);
projectsRouter.patch('/:id/specs/:specId', requireOwnedProject,
  validateBody({ properties: { version: 'string' }, required: ['version'] }), updateSpec);
projectsRouter.delete('/:id/specs/:specId', requireOwnedProject, deleteSpec);

projectsRouter.get('/:id/keys', requireOwnedProject, getKeys);
