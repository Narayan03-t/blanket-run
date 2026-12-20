import { Router } from 'express';
import adminRoutes from './adminRoutes.js';
import allocationRoutes from './allocationRoutes.js';
import authRoutes from './authRoutes.js';
import dashboardRoutes from './dashboardRoutes.js';
import deliveryRoutes from './deliveryRoutes.js';
import donationRoutes from './donationRoutes.js';
import healthRoutes from './healthRoutes.js';
import pickupRoutes from './pickupRoutes.js';
import shelterRequestRoutes from './shelterRequestRoutes.js';
import shelterRoutes from './shelterRoutes.js';
import volunteerRoutes from './volunteerRoutes.js';

const router = Router();

router.use('/health', healthRoutes);
router.use('/auth', authRoutes);
router.use('/admin', adminRoutes);
router.use('/dashboard', dashboardRoutes);
router.use('/donations', donationRoutes);
router.use('/shelters', shelterRoutes);
router.use('/shelter-requests', shelterRequestRoutes);
router.use('/allocations', allocationRoutes);
router.use('/volunteers', volunteerRoutes);
router.use('/pickups', pickupRoutes);
router.use('/deliveries', deliveryRoutes);

export default router;
