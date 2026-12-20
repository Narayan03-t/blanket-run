import { Router } from 'express';
import {
  cancelAllocation,
  createAllocation,
  getAllocationById,
  getAllocationReconciliation,
  listAllocations,
} from '../controllers/allocationController.js';
import { authorizeRoles, requireAuth, requireCsrf } from '../middleware/auth.js';
import { requireDatabase } from '../middleware/requireDatabase.js';

const router = Router();

router.use(requireDatabase);
router.use(requireAuth);

router.get('/reconcile', authorizeRoles('admin'), getAllocationReconciliation);
router.get('/', listAllocations);
router.post('/', requireCsrf, authorizeRoles('admin'), createAllocation);
router.get('/:id', getAllocationById);
router.patch('/:id/cancel', requireCsrf, authorizeRoles('admin'), cancelAllocation);

export default router;
