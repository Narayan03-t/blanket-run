import { Router } from 'express';
import {
  createShelter,
  getMyShelter,
  getShelterById,
  listShelters,
  updateShelter,
  verifyShelter,
} from '../controllers/shelterController.js';
import { authorizeRoles, requireAuth, requireCsrf } from '../middleware/auth.js';
import { requireDatabase } from '../middleware/requireDatabase.js';

const router = Router();

router.use(requireDatabase);
router.use(requireAuth);

router.get('/mine', authorizeRoles('shelter_manager', 'admin'), getMyShelter);
router.get('/', listShelters);
router.post('/', requireCsrf, authorizeRoles('shelter_manager', 'admin'), createShelter);
router.get('/:id', getShelterById);
router.patch('/:id', requireCsrf, authorizeRoles('shelter_manager', 'admin'), updateShelter);
router.patch('/:id/verification', requireCsrf, authorizeRoles('admin'), verifyShelter);

export default router;
