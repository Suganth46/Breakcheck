import { changeShare } from '../controllers/share.js';
import { getKeys, issueKey, revokeKey } from '../controllers/apiKeys.js';
import { Router } from 'express';
import { updateProject, deleteProject, updateBaseline, createProject, listProjects } from '../controllers/projects.js';
import { authenticate } from '../middleware/auth.js';
import { validateBody } from '../middleware/validateBody.js';
import { importUrl, updateSpec, deleteSpec, getSpec, listSpecs, uploadSpec } from '../controllers/specs.js';
import { compareVersions, listComparisons } from '../controllers/comparisons.js';
import { clientsRouter } from './clients.js';
import { requireProjectAccess, requireProjectRole } from '../middleware/project.js';
import { projectMembersRouter } from './projectMembers.js';

export const projectsRouter = Router();
projectsRouter.use(authenticate);
projectsRouter.route('/:id/comparisons/:report/share')
  .post(requireProjectAccess, requireProjectRole('owner'), changeShare)
  .delete(requireProjectAccess, requireProjectRole('owner'), changeShare);
projectsRouter.post('/', validateBody({ properties: { name: 'string' }, required: ['name'] }), createProject);
projectsRouter.get('/', listProjects);
projectsRouter.post('/:id/specs', requireProjectAccess, requireProjectRole('editor'),
  validateBody({ properties: { version: 'string', content: ['object', 'string'] }, required: ['version', 'content'] }), uploadSpec);
projectsRouter.post('/:id/specs/import', requireProjectAccess, requireProjectRole('editor'),
  validateBody({ properties: { version: 'string', url: 'string' }, required: ['version','url'] }), importUrl);
projectsRouter.get('/:id/specs', requireProjectAccess, listSpecs);
projectsRouter.get('/:id/specs/:specId', requireProjectAccess, getSpec);
projectsRouter.post('/:id/comparisons', requireProjectAccess, requireProjectRole('editor'),
  validateBody({ properties: { from: 'integer', to: 'integer' }, required: ['from', 'to'] }), compareVersions);
projectsRouter.get('/:id/comparisons', requireProjectAccess, listComparisons);
projectsRouter.use('/:id/members', requireProjectAccess, projectMembersRouter);
projectsRouter.use('/:id/clients', requireProjectAccess, clientsRouter);

projectsRouter.post('/:id/keys', requireProjectAccess, requireProjectRole('owner'),
  validateBody({ properties: { label: ['string', 'null'] } }), issueKey);
projectsRouter.delete('/:id/keys', requireProjectAccess, requireProjectRole('owner'),
  validateBody({ properties: { key_id: 'integer' }, required: ['key_id'] }), revokeKey);

projectsRouter.put('/:id/baseline', requireProjectAccess, requireProjectRole('editor'),
  validateBody({ properties: { spec_id: 'integer' }, required: ['spec_id'] }), updateBaseline);

projectsRouter.patch('/:id', requireProjectAccess, requireProjectRole('owner'),
  validateBody({ properties: { name: 'string' }, required: ['name'] }), updateProject);
projectsRouter.delete('/:id', requireProjectAccess, requireProjectRole('owner'), deleteProject);
projectsRouter.patch('/:id/specs/:specId', requireProjectAccess, requireProjectRole('editor'),
  validateBody({ properties: { version: 'string' }, required: ['version'] }), updateSpec);
projectsRouter.delete('/:id/specs/:specId', requireProjectAccess, requireProjectRole('editor'), deleteSpec);

projectsRouter.get('/:id/keys', requireProjectAccess, requireProjectRole('owner'), getKeys);
