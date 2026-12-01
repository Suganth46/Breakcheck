import { Router } from 'express';
import { getUsageOptions, createClient, deleteClient, getClient, listClients, updateClient } from '../controllers/clients.js';

export const clientsRouter = Router();
clientsRouter.param('clientId', (req, res, next, value) => {
  const id = Number(value);
  if (!/^[1-9]\d*$/.test(value) || !Number.isInteger(id) || id > 2147483647) {
    throw Object.assign(new Error('Invalid client ID'), { status: 400, expose: true });
  }
  req.clientId = id;
  next();
});

clientsRouter.post('/', createClient);
clientsRouter.get('/', listClients);
clientsRouter.get('/usage-options', getUsageOptions);
clientsRouter.get('/:clientId', getClient);
clientsRouter.put('/:clientId', updateClient);
clientsRouter.delete('/:clientId', deleteClient);
