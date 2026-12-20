import { Router } from 'express';
import {
  createDonation,
  getDonationById,
  getDonationSummary,
  listDonations,
  updateDonationStatus,
} from '../controllers/donationController.js';
import { authorizeRoles, requireAuth, requireCsrf } from '../middleware/auth.js';
import { requireDatabase } from '../middleware/requireDatabase.js';

const router = Router();

router.use(requireDatabase);
router.use(requireAuth);

router.get('/summary', getDonationSummary);
router.get('/', listDonations);
router.post('/', requireCsrf, authorizeRoles('donor', 'admin'), createDonation);
router.get('/:id', getDonationById);
router.patch('/:id/status', requireCsrf, updateDonationStatus);

export default router;
