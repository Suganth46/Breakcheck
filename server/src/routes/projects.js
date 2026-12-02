import { issueKey, revokeKey } from '../controllers/apiKeys.js';
import { Router } from 'express';
import { updateBaseline, createProject, listProjects } from '../controllers/projects.js';
import { authenticate } from '../middleware/auth.js';
import { requireOwnedProject } from '../middleware/project.js';
import { getSpec, listSpecs, uploadSpec } from '../controllers/specs.js';
import { compareVersions, listComparisons } from '../controllers/comparisons.js';
import { clientsRouter } from './clients.js';

export const projectsRouter = Router();
projectsRouter.use(authenticate);
projectsRouter.post('/', createProject);
projectsRouter.get('/', listProjects);
projectsRouter.post('/:id/specs', requireOwnedProject, uploadSpec);
projectsRouter.get('/:id/specs', requireOwnedProject, listSpecs);
projectsRouter.get('/:id/specs/:specId', requireOwnedProject, getSpec);
projectsRouter.post('/:id/comparisons', requireOwnedProject, compareVersions);
projectsRouter.get('/:id/comparisons', requireOwnedProject, listComparisons);
projectsRouter.use('/:id/clients', requireOwnedProject, clientsRouter);

projectsRouter.post('/:id/keys', requireOwnedProject, issueKey);
projectsRouter.delete('/:id/keys', requireOwnedProject, revokeKey);

projectsRouter.put('/:id/baseline', requireOwnedProject, updateBaseline);
