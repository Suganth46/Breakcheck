import { Router } from 'express';
import { createProject, listProjects } from '../controllers/projects.js';
import { authenticate } from '../middleware/auth.js';

export const projectsRouter = Router();
projectsRouter.use(authenticate);
projectsRouter.post('/', createProject);
projectsRouter.get('/', listProjects);
