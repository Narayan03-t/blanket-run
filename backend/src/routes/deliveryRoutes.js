import { Router } from 'express';
import {
  assignDeliveryVolunteer,
  confirmDelivery,
  createDelivery,
  getDeliveryById,
  getDeliveryNavigation,
  getDeliveryReconciliation,
  getDeliveryRoute,
  listDeliveries,
  reportDeliveryException,
  updateDeliveryStatus,
} from '../controllers/deliveryController.js';
import { authorizeRoles, requireAuth, requireCsrf } from '../middleware/auth.js';
import { requireDatabase } from '../middleware/requireDatabase.js';

const router = Router();

router.use(requireDatabase);
router.use(requireAuth);

router.get('/reconcile', authorizeRoles('admin'), getDeliveryReconciliation);
router.get('/', listDeliveries);
router.post('/', requireCsrf, authorizeRoles('admin'), createDelivery);
router.get('/:id/navigation', getDeliveryNavigation);
router.get('/:id/route', getDeliveryRoute);
router.get('/:id', getDeliveryById);
router.patch('/:id/assign', requireCsrf, authorizeRoles('admin'), assignDeliveryVolunteer);
router.patch('/:id/status', requireCsrf, authorizeRoles('volunteer', 'admin'), updateDeliveryStatus);
router.patch('/:id/exception', requireCsrf, reportDeliveryException);
router.patch(
  '/:id/confirm',
  requireCsrf,
  authorizeRoles('shelter_manager', 'admin'),
  confirmDelivery
);

export default router;
