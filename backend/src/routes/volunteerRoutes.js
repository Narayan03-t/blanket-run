import { Router } from 'express';
import {
  getMyVolunteerProfile,
  listVolunteerProfiles,
  upsertMyVolunteerProfile,
  verifyVolunteerProfile,
} from '../controllers/volunteerController.js';
import { authorizeRoles, requireAuth, requireCsrf } from '../middleware/auth.js';
import { requireDatabase } from '../middleware/requireDatabase.js';

const router = Router();

router.use(requireDatabase);
router.use(requireAuth);

router.get('/me', authorizeRoles('volunteer', 'admin'), getMyVolunteerProfile);
router.put('/me', requireCsrf, authorizeRoles('volunteer', 'admin'), upsertMyVolunteerProfile);
router.get('/', authorizeRoles('admin'), listVolunteerProfiles);
router.patch('/:id/verification', requireCsrf, authorizeRoles('admin'), verifyVolunteerProfile);

export default router;
