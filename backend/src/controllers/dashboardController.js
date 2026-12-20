import { AuditLog } from '../models/AuditLog.js';
import { Delivery } from '../models/Delivery.js';
import { Donation } from '../models/Donation.js';
import { PickupJob } from '../models/PickupJob.js';
import { Shelter } from '../models/Shelter.js';
import { ShelterRequest } from '../models/ShelterRequest.js';
import { VolunteerProfile } from '../models/VolunteerProfile.js';

export async function getDashboardSummary(req, res, next) {
  try {
    const role = req.user.role;
    const isAdmin = role === 'admin';
    const isDonor = role === 'donor';
    const isVolunteer = role === 'volunteer';
    const isManager = role === 'shelter_manager';

    let ownShelter = null;
    if (isManager) {
      ownShelter = await Shelter.findOne({ manager: req.user._id }).select('_id verificationStatus');
    }

    let ownDonationIds = [];
    if (isDonor) {
      const ownDonations = await Donation.find({ donor: req.user._id }).select('_id');
      ownDonationIds = ownDonations.map((d) => d._id);
    }

    // 1. Donations summary (distinct record counts vs item quantities)
    const donationMatch = isDonor
      ? { donor: req.user._id }
      : { status: { $ne: 'cancelled' } };

    const [donationAgg] = await Donation.aggregate([
      { $match: donationMatch },
      {
        $group: {
          _id: null,
          recordCount: { $sum: 1 },
          totalQuantity: { $sum: '$quantity' },
          allocatedQuantity: { $sum: { $ifNull: ['$allocatedQuantity', 0] } },
          fulfilledQuantity: { $sum: { $ifNull: ['$fulfilledQuantity', 0] } },
        },
      },
    ]);

    const donTotal = donationAgg?.totalQuantity || 0;
    const donAllocated = donationAgg?.allocatedQuantity || 0;
    const donFulfilled = donationAgg?.fulfilledQuantity || 0;

    // 2. Shelter requests summary
    let reqMatch = {};
    if (isAdmin) {
      reqMatch = {};
    } else if (isManager) {
      reqMatch = ownShelter ? { shelter: ownShelter._id } : { _id: null };
    } else {
      const verifiedShelters = await Shelter.find({
        verificationStatus: 'verified',
        isActive: true,
      }).select('_id');
      reqMatch = {
        shelter: { $in: verifiedShelters.map((s) => s._id) },
        status: { $in: ['open', 'partially_fulfilled', 'fulfilled'] },
      };
    }

    const [reqTotals, reqStatusRows] = await Promise.all([
      ShelterRequest.aggregate([
        { $match: reqMatch },
        {
          $group: {
            _id: null,
            recordCount: { $sum: 1 },
            totalRequestedQuantity: { $sum: '$quantityRequested' },
            totalAllocatedQuantity: { $sum: '$quantityAllocated' },
            totalDeliveredQuantity: { $sum: '$quantityDelivered' },
          },
        },
      ]),
      ShelterRequest.aggregate([
        { $match: reqMatch },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
    ]);

    const reqByStatus = Object.fromEntries(reqStatusRows.map((r) => [r._id, r.count]));
    const reqTotalRequested = reqTotals[0]?.totalRequestedQuantity || 0;
    const reqTotalAllocated = reqTotals[0]?.totalAllocatedQuantity || 0;
    const reqTotalDelivered = reqTotals[0]?.totalDeliveredQuantity || 0;

    // 3. Pickup jobs summary (null for donors who do not manage pickups)
    let pickupJobsSummary = null;
    if (!isDonor) {
      let pickupMatch = {};
      if (isVolunteer) {
        const profile = await VolunteerProfile.findOne({ user: req.user._id }).select(
          'verificationStatus'
        );
        if (profile?.verificationStatus === 'verified') {
          pickupMatch = {
            $or: [{ assignedVolunteer: req.user._id }, { status: 'open', assignedVolunteer: null }],
          };
        } else {
          pickupMatch = { assignedVolunteer: req.user._id };
        }
      } else if (isManager) {
        pickupMatch = ownShelter ? { shelter: ownShelter._id } : { _id: null };
      }

      const pickupRows = await PickupJob.aggregate([
        { $match: pickupMatch },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]);
      const pMap = Object.fromEntries(pickupRows.map((r) => [r._id, r.count]));
      pickupJobsSummary = {
        openCount: pMap.open || 0,
        activeCount: (pMap.accepted || 0) + (pMap.assigned || 0) + (pMap.en_route_pickup || 0),
        pickedUpCount: pMap.picked_up || 0,
        cancelledCount: pMap.cancelled || 0,
      };
    }

    // 4. Deliveries summary (role-scoped)
    let deliveryMatch = {};
    if (isVolunteer) {
      deliveryMatch = { assignedVolunteer: req.user._id };
    } else if (isManager) {
      deliveryMatch = ownShelter ? { shelter: ownShelter._id } : { _id: null };
    } else if (isDonor) {
      deliveryMatch = { donation: { $in: ownDonationIds } };
    }

    const [deliveryStatusRows, deliveredItemsAgg] = await Promise.all([
      Delivery.aggregate([
        { $match: deliveryMatch },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      Delivery.aggregate([
        { $match: { ...deliveryMatch, status: 'delivered' } },
        { $group: { _id: null, deliveredItemQuantity: { $sum: '$deliveredQuantity' } } },
      ]),
    ]);

    const dMap = Object.fromEntries(deliveryStatusRows.map((r) => [r._id, r.count]));

    // 5. Recent audit events (admin only, non-PII)
    let recentAudit = null;
    if (isAdmin) {
      const logs = await AuditLog.find({})
        .sort({ createdAt: -1 })
        .limit(8)
        .select('action entityType actorRole createdAt')
        .lean();
      recentAudit = logs.map((l) => ({
        id: l._id.toString(),
        action: l.action,
        entityType: l.entityType,
        actorRole: l.actorRole,
        createdAt: l.createdAt,
      }));
    }

    return res.status(200).json({
      dashboard: {
        role,
        scope: isAdmin ? 'system' : isManager ? 'own_shelter' : isDonor ? 'own_donations' : 'volunteer',
        donations: {
          recordCount: donationAgg?.recordCount || 0,
          totalQuantity: donTotal,
          allocatedQuantity: donAllocated,
          remainingQuantity: Math.max(0, donTotal - donAllocated),
          fulfilledQuantity: donFulfilled,
        },
        shelterRequests: {
          recordCount: reqTotals[0]?.recordCount || 0,
          openCount: (reqByStatus.open || 0) + (reqByStatus.partially_fulfilled || 0),
          pendingApprovalCount: reqByStatus.pending_approval || 0,
          partiallyFulfilledCount: reqByStatus.partially_fulfilled || 0,
          fulfilledCount: reqByStatus.fulfilled || 0,
          totalRequestedQuantity: reqTotalRequested,
          totalAllocatedQuantity: reqTotalAllocated,
          totalDeliveredQuantity: reqTotalDelivered,
          outstandingQuantity: Math.max(0, reqTotalRequested - reqTotalDelivered),
        },
        pickupJobs: pickupJobsSummary,
        deliveries: {
          awaitingPickupCount: dMap.awaiting_pickup || 0,
          inTransitCount: dMap.in_transit || 0,
          arrivedCount: dMap.arrived || 0,
          deliveredCount: dMap.delivered || 0,
          exceptionCount: dMap.exception || 0,
          cancelledCount: dMap.cancelled || 0,
          deliveredItemQuantity: deliveredItemsAgg[0]?.deliveredItemQuantity || 0,
        },
        recentAudit,
      },
    });
  } catch (error) {
    return next(error);
  }
}
