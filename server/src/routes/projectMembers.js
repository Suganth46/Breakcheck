import { Router } from 'express';
import {
  addMember, listMembers, removeMember, updateMember,
} from '../controllers/projectMembers.js';
import { requireProjectRole } from '../middleware/project.js';
import { validateBody } from '../middleware/validateBody.js';

export const projectMembersRouter = Router({ mergeParams: true });
projectMembersRouter.param('memberId', (req, res, next, value) => {
  const memberId = Number(value);
  if (!/^[1-9]\d*$/.test(value) || !Number.isInteger(memberId) || memberId > 2147483647) {
    throw Object.assign(new Error('Invalid member ID'), { status: 400, expose: true });
  }
  req.memberId = memberId;
  next();
});

projectMembersRouter.get('/', listMembers);
projectMembersRouter.post('/', requireProjectRole('owner'),
  validateBody({ properties: { email: 'string', role: 'string' }, required: ['email', 'role'] }), addMember);
projectMembersRouter.patch('/:memberId', requireProjectRole('owner'),
  validateBody({ properties: { role: 'string' }, required: ['role'] }), updateMember);
projectMembersRouter.delete('/:memberId', requireProjectRole('owner'), removeMember);
