import express from 'express';
import { getClients, createClient, getClientById, updateClient, deleteClient } from '../controllers/client.controller';
import { Permission } from "../config/permissions";
import { authenticate as protect, requirePermission } from '../middleware/auth.middleware';

const router = express.Router();

router.use(protect);

router.route('/')
  .get(getClients)
  .post(requirePermission(Permission.CLIENT_CREATE), createClient);

router.route('/:id')
  .get(getClientById)
  .put(requirePermission(Permission.CLIENT_UPDATE), updateClient)
  .delete(requirePermission(Permission.CLIENT_DELETE), deleteClient);

export default router;
