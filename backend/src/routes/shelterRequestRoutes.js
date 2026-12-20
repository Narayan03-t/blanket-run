import { Router } from 'express';
import {
  cancelShelterRequest,
  createShelterRequest,
  getShelterRequestById,
  getShelterRequestSummary,
  listShelterRequests,
  reviewShelterRequest,
  updateShelterRequest,
} from '../controllers/shelterRequestController.js';
import { authorizeRoles, requireAuth, requireCsrf } from '../middleware/auth.js';
import { requireDatabase } from '../middleware/requireDatabase.js';

const router = Router();

router.use(requireDatabase);
router.use(requireAuth);

router.get('/summary', getShelterRequestSummary);
router.get('/', listShelterRequests);
router.post('/', requireCsrf, authorizeRoles('shelter_manager', 'admin'), createShelterRequest);
router.get('/:id', getShelterRequestById);
router.patch('/:id', requireCsrf, authorizeRoles('shelter_manager', 'admin'), updateShelterRequest);
router.patch('/:id/cancel', requireCsrf, authorizeRoles('shelter_manager', 'admin'), cancelShelterRequest);
router.patch('/:id/review', requireCsrf, authorizeRoles('admin'), reviewShelterRequest);

export default router;
