import { Router } from 'express';
import { createProject, listProjects } from '../controllers/projects.js';
import { authenticate } from '../middleware/auth.js';
import { requireOwnedProject } from '../middleware/project.js';
import { listSpecs, uploadSpec } from '../controllers/specs.js';

export const projectsRouter = Router();
projectsRouter.use(authenticate);
projectsRouter.post('/', createProject);
projectsRouter.get('/', listProjects);
projectsRouter.post('/:id/specs', requireOwnedProject, uploadSpec);
projectsRouter.get('/:id/specs', requireOwnedProject, listSpecs);
