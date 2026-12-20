import { Router } from 'express';
import {
  assignPickupJob,
  claimPickupJob,
  createPickupJob,
  getPickupJobById,
  getPickupJobNavigation,
  listPickupJobs,
  updatePickupJobStatus,
} from '../controllers/pickupController.js';
import { authorizeRoles, requireAuth, requireCsrf } from '../middleware/auth.js';
import { requireDatabase } from '../middleware/requireDatabase.js';

const router = Router();

router.use(requireDatabase);
router.use(requireAuth);

router.get('/', listPickupJobs);
router.post('/', requireCsrf, authorizeRoles('admin'), createPickupJob);
router.get('/:id/navigation', getPickupJobNavigation);
router.get('/:id', getPickupJobById);
router.post('/:id/claim', requireCsrf, authorizeRoles('volunteer'), claimPickupJob);
router.patch('/:id/assign', requireCsrf, authorizeRoles('admin'), assignPickupJob);
router.patch('/:id/status', requireCsrf, authorizeRoles('volunteer', 'admin'), updatePickupJobStatus);

export default router;
