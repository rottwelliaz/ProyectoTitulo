import { Router } from 'express';
import { authenticate, authorizeRoles } from '../middleware/auth';
import { rateLimit } from '../middleware/security';
import type { AuthRequest } from '../middleware/auth';
import {
  createLugarTrabajo,
  deleteLugarTrabajo,
  getLugarTrabajoById,
  getLugaresTrabajo,
  updateLugarTrabajo,
  lookupWorkplaceAddress,
  searchAddress,
} from '../controllers/lugartrabajo';

const router = Router();

router.use(authenticate);
router.post('/buscar-direccion', authorizeRoles('barbero', 'admin'),
  rateLimit(30, 60000, (req: AuthRequest) => String(req.user!.id)), searchAddress);

router.post('/direccion', authorizeRoles('barbero', 'admin'),
  rateLimit(30, 60000, (req: AuthRequest) => String(req.user!.id)), lookupWorkplaceAddress);

router.get('/', authorizeRoles('barbero', 'admin'), getLugaresTrabajo);
router.get('/:id', authorizeRoles('barbero', 'admin'), getLugarTrabajoById);
router.post('/', authorizeRoles('barbero', 'admin'), createLugarTrabajo);
router.put('/:id', authorizeRoles('barbero', 'admin'), updateLugarTrabajo);
router.delete('/:id', authorizeRoles('barbero', 'admin'), deleteLugarTrabajo);

export default router;
