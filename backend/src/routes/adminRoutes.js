import { Router } from 'express';
import {
  getAdminOverview,
  listAdminAuditLogs,
  listAdminUsers,
  updateAdminUserRole,
  updateAdminUserStatus,
} from '../controllers/adminController.js';
import { authorizeRoles, requireAuth, requireCsrf } from '../middleware/auth.js';
import { requireDatabase } from '../middleware/requireDatabase.js';

const router = Router();

router.use(requireDatabase);
router.use(requireAuth);
router.use(authorizeRoles('admin'));

router.get('/overview', getAdminOverview);
router.get('/users', listAdminUsers);
router.patch('/users/:id/role', requireCsrf, updateAdminUserRole);
router.patch('/users/:id/status', requireCsrf, updateAdminUserStatus);
// Audit logs are strictly read-only (append-only via application workflows)
router.get('/audit-logs', listAdminAuditLogs);

export default router;
