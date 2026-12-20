import mongoose from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import { Allocation } from '../models/Allocation.js';
import { Delivery } from '../models/Delivery.js';
import { PickupJob } from '../models/PickupJob.js';
import { Shelter } from '../models/Shelter.js';
import { User } from '../models/User.js';
import { VolunteerProfile } from '../models/VolunteerProfile.js';
import {
  releaseDonationQuantity,
  releaseShelterRequestQuantity,
} from '../services/allocationService.js';
import { applyDeliveredInventory, reconcileAllInventory } from '../services/deliveryService.js';
import {
  buildExternalNavigationLinks,
  fetchDrivingRoute,
  isValidLngLat,
} from '../services/routingService.js';
import { recordAuditLog } from '../utils/audit.js';
import {
  ALLOWED_DELIVERY_TRANSITIONS,
  parseDeliveryListQuery,
  validateConfirmDeliveryInput,
  validateCreateDeliveryInput,
  validateDeliveryExceptionInput,
  validateDeliveryStatusInput,
} from '../validators/deliveryValidators.js';

const ACTIVE_VOLUNTEER_STATUSES = new Set([
  'awaiting_pickup',
  'in_transit',
  'arrived',
  'exception',
]);

function getSerializationFlags(delivery, user) {
  if (user.role === 'admin') {
    return { includeShelterPrivate: true, includePickupSummary: true, includeHistory: true };
  }
  const isAssignedVol =
    user.role === 'volunteer' &&
    delivery.assignedVolunteer &&
    (delivery.assignedVolunteer._id?.toString() || delivery.assignedVolunteer.toString()) ===
      user._id.toString();

  if (isAssignedVol) {
    const active = ACTIVE_VOLUNTEER_STATUSES.has(delivery.status);
    return {
      includeShelterPrivate: active,
      includePickupSummary: active,
      includeHistory: true,
    };
  }

  if (user.role === 'shelter_manager') {
    return { includeShelterPrivate: true, includePickupSummary: false, includeHistory: true };
  }

  // Donor receives minimal status/quantity summary without shelter contact/address
  return { includeShelterPrivate: false, includePickupSummary: false, includeHistory: false };
}

async function populateDelivery(query) {
  return query.populate([
    { path: 'shelter', select: 'manager name address contactPhone dropOffInstructions' },
    { path: 'donation', select: 'donor donorName category' },
    { path: 'shelterRequest', select: 'category quantityRequested quantityAllocated quantityDelivered status' },
    { path: 'pickupJob', select: 'status pickupZone assignedVolunteer' },
    { path: 'assignedVolunteer', select: 'name' },
  ]);
}

export async function createDelivery(req, res, next) {
  try {
    const validation = validateCreateDeliveryInput(req.body);
    if (!validation.valid) {
      const error = new AppError('Validation failed for delivery creation.', 400, {
        fieldErrors: validation.errors,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    const { allocationId, note } = validation.data;
    if (!mongoose.isValidObjectId(allocationId)) {
      const error = new AppError('Invalid allocation identifier.', 400);
      error.code = 'INVALID_ID';
      return next(error);
    }

    const allocation = await Allocation.findById(allocationId);
    if (!allocation) {
      const error = new AppError('Allocation not found.', 404);
      error.code = 'NOT_FOUND';
      return next(error);
    }

    if (!['active', 'in_transit'].includes(allocation.status)) {
      const error = new AppError(
        `Deliveries can only be created for active or in_transit allocations (current: "${allocation.status}").`,
        409
      );
      error.code = 'ALLOCATION_NOT_ELIGIBLE';
      return next(error);
    }

    const existing = await Delivery.findOne({ allocation: allocation._id }).select('_id');
    if (existing) {
      const error = new AppError('A delivery already exists for this allocation.', 409);
      error.code = 'DELIVERY_EXISTS';
      return next(error);
    }

    let pickupJob = null;
    if (allocation.fulfillmentMode === 'volunteer_pickup') {
      pickupJob = await PickupJob.findOne({ allocation: allocation._id });
      if (!pickupJob || pickupJob.status === 'cancelled') {
        const error = new AppError(
          'An active or completed pickup job is required before creating a volunteer delivery.',
          409
        );
        error.code = 'PICKUP_JOB_REQUIRED';
        return next(error);
      }
    }

    const delivery = await Delivery.create({
      allocation: allocation._id,
      pickupJob: pickupJob ? pickupJob._id : null,
      donation: allocation.donation,
      shelterRequest: allocation.shelterRequest,
      shelter: allocation.shelter,
      assignedVolunteer: pickupJob?.assignedVolunteer || null,
      expectedQuantity: allocation.quantity,
      deliveredQuantity: 0,
      status: 'awaiting_pickup',
      inventoryApplied: false,
      inventoryAppliedQuantity: 0,
      version: 0,
      statusHistory: [
        {
          status: 'awaiting_pickup',
          changedBy: req.user._id,
          changedAt: new Date(),
          note: note || 'Delivery record created from allocation.',
        },
      ],
    });

    await recordAuditLog({
      actor: req.user,
      action: 'delivery.created',
      entityType: 'Delivery',
      entityId: delivery._id,
      metadata: {
        allocationId: allocation._id.toString(),
        expectedQuantity: delivery.expectedQuantity,
      },
    });

    const populated = await populateDelivery(Delivery.findById(delivery._id));
    return res.status(201).json({
      delivery: populated.toJSONForUser(getSerializationFlags(populated, req.user)),
    });
  } catch (error) {
    if (error.code === 11000) {
      const conflictError = new AppError('A delivery already exists for this allocation.', 409);
      conflictError.code = 'DELIVERY_EXISTS';
      return next(conflictError);
    }
    return next(error);
  }
}

export async function listDeliveries(req, res, next) {
  try {
    const queryResult = parseDeliveryListQuery(req.query);
    if (!queryResult.valid) {
      const error = new AppError('Invalid query parameters.', 400, {
        fieldErrors: queryResult.errors,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    const { page, limit, status } = queryResult.data;
    const filter = {};

    if (req.user.role === 'volunteer') {
      filter.assignedVolunteer = req.user._id;
    } else if (req.user.role === 'shelter_manager') {
      const ownShelter = await Shelter.findOne({ manager: req.user._id }).select('_id');
      if (!ownShelter) {
        return res.status(200).json({
          deliveries: [],
          pagination: {
            page,
            limit,
            total: 0,
            totalPages: 1,
            hasNextPage: false,
            hasPrevPage: false,
          },
          scope: 'own_shelter',
        });
      }
      filter.shelter = ownShelter._id;
    } else if (req.user.role === 'donor') {
      const { Donation } = await import('../models/Donation.js');
      const ownDonations = await Donation.find({ donor: req.user._id }).select('_id');
      filter.donation = { $in: ownDonations.map((d) => d._id) };
    }

    if (status) {
      filter.status = status;
    }

    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      populateDelivery(Delivery.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit)),
      Delivery.countDocuments(filter),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));

    return res.status(200).json({
      deliveries: items.map((item) => item.toJSONForUser(getSerializationFlags(item, req.user))),
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
      scope: req.user.role,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getDeliveryById(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      const error = new AppError('Invalid delivery identifier.', 400);
      error.code = 'INVALID_ID';
      return next(error);
    }

    const delivery = await populateDelivery(Delivery.findById(id));
    if (!delivery) {
      const error = new AppError('Delivery not found.', 404);
      error.code = 'NOT_FOUND';
      return next(error);
    }

    const isAdmin = req.user.role === 'admin';
    const isAssigned =
      delivery.assignedVolunteer?._id?.toString() === req.user._id.toString();
    const isShelterManager =
      req.user.role === 'shelter_manager' &&
      delivery.shelter?.manager?.toString() === req.user._id.toString();
    const isDonor =
      req.user.role === 'donor' &&
      delivery.donation?.donor?.toString() === req.user._id.toString();

    if (!isAdmin && !isAssigned && !isShelterManager && !isDonor) {
      const error = new AppError('You do not have permission to view this delivery.', 403);
      error.code = 'FORBIDDEN';
      return next(error);
    }

    return res.status(200).json({
      delivery: delivery.toJSONForUser(getSerializationFlags(delivery, req.user)),
    });
  } catch (error) {
    return next(error);
  }
}

export async function assignDeliveryVolunteer(req, res, next) {
  try {
    const { id } = req.params;
    const volunteerUserId =
      typeof req.body?.volunteerUserId === 'string' ? req.body.volunteerUserId.trim() : '';
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 300) : '';

    if (!mongoose.isValidObjectId(id) || !mongoose.isValidObjectId(volunteerUserId)) {
      const error = new AppError('Valid delivery ID and volunteerUserId are required.', 400);
      error.code = 'INVALID_ID';
      return next(error);
    }

    const [delivery, targetUser, profile] = await Promise.all([
      Delivery.findById(id),
      User.findById(volunteerUserId),
      VolunteerProfile.findOne({ user: volunteerUserId }),
    ]);

    if (!delivery) {
      const error = new AppError('Delivery not found.', 404);
      error.code = 'NOT_FOUND';
      return next(error);
    }
    if (['delivered', 'cancelled'].includes(delivery.status)) {
      const error = new AppError(`Cannot reassign a delivery in status "${delivery.status}".`, 409);
      error.code = 'INVALID_STATUS_TRANSITION';
      return next(error);
    }
    if (!targetUser || targetUser.role !== 'volunteer' || !targetUser.isActive) {
      const error = new AppError('Target user must be an active volunteer account.', 400);
      error.code = 'INVALID_VOLUNTEER';
      return next(error);
    }
    if (!profile || profile.verificationStatus !== 'verified') {
      const error = new AppError('Only verified volunteers may be assigned deliveries.', 409);
      error.code = 'VOLUNTEER_NOT_VERIFIED';
      return next(error);
    }

    const updated = await Delivery.findOneAndUpdate(
      { _id: delivery._id, status: delivery.status, version: delivery.version },
      {
        $set: { assignedVolunteer: targetUser._id },
        $inc: { version: 1 },
        $push: {
          statusHistory: {
            status: delivery.status,
            changedBy: req.user._id,
            changedAt: new Date(),
            note: note || 'Volunteer assigned/reassigned by administrator.',
          },
        },
      },
      { returnDocument: 'after', runValidators: true }
    );

    if (!updated) {
      const error = new AppError('Delivery updated concurrently. Refresh and retry.', 409);
      error.code = 'CONCURRENT_UPDATE';
      return next(error);
    }

    await recordAuditLog({
      actor: req.user,
      action: 'delivery.assigned',
      entityType: 'Delivery',
      entityId: updated._id,
      metadata: {
        previousVolunteerId: delivery.assignedVolunteer?.toString() || null,
        assignedVolunteerId: targetUser._id.toString(),
      },
    });

    const populated = await populateDelivery(Delivery.findById(updated._id));
    return res.status(200).json({
      delivery: populated.toJSONForUser(getSerializationFlags(populated, req.user)),
    });
  } catch (error) {
    return next(error);
  }
}

export async function updateDeliveryStatus(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      const error = new AppError('Invalid delivery identifier.', 400);
      error.code = 'INVALID_ID';
      return next(error);
    }

    const validation = validateDeliveryStatusInput(req.body);
    if (!validation.valid) {
      const error = new AppError('Validation failed for delivery status update.', 400, {
        fieldErrors: validation.errors,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    const delivery = await Delivery.findById(id);
    if (!delivery) {
      const error = new AppError('Delivery not found.', 404);
      error.code = 'NOT_FOUND';
      return next(error);
    }

    const isAdmin = req.user.role === 'admin';
    const isAssigned =
      delivery.assignedVolunteer &&
      delivery.assignedVolunteer.toString() === req.user._id.toString();

    const { status: nextStatus, note } = validation.data;

    if (nextStatus === 'cancelled' && !isAdmin) {
      const error = new AppError('Only administrators may cancel deliveries.', 403);
      error.code = 'FORBIDDEN';
      return next(error);
    }
    if (!isAdmin && !isAssigned) {
      const error = new AppError('Only the assigned volunteer or an admin may update delivery status.', 403);
      error.code = 'FORBIDDEN';
      return next(error);
    }

    const allowedNext = ALLOWED_DELIVERY_TRANSITIONS[delivery.status] || [];
    if (!allowedNext.includes(nextStatus)) {
      const error = new AppError(
        `Cannot transition delivery from "${delivery.status}" to "${nextStatus}".`,
        400
      );
      error.code = 'INVALID_STATUS_TRANSITION';
      return next(error);
    }

    if (nextStatus === 'in_transit' && delivery.pickupJob) {
      const pickupJob = await PickupJob.findById(delivery.pickupJob).select('status');
      if (!pickupJob || pickupJob.status !== 'picked_up') {
        const error = new AppError(
          'Volunteer pickup must be marked picked_up before starting delivery transit.',
          409
        );
        error.code = 'PICKUP_NOT_COMPLETED';
        return next(error);
      }
    }

    const setFields = { status: nextStatus };
    if (nextStatus === 'in_transit') setFields.inTransitAt = new Date();
    if (nextStatus === 'arrived') setFields.arrivedAt = new Date();
    if (nextStatus === 'cancelled') {
      if (delivery.inventoryApplied) {
        const error = new AppError(
          'Cannot cancel a delivery whose inventory has already been applied.',
          409
        );
        error.code = 'DELIVERY_ALREADY_APPLIED';
        return next(error);
      }
      setFields.cancelledAt = new Date();
      setFields.cancellationReason = note;
    }

    const updated = await Delivery.findOneAndUpdate(
      { _id: delivery._id, status: delivery.status, version: delivery.version },
      {
        $set: setFields,
        $inc: { version: 1 },
        $push: {
          statusHistory: {
            status: nextStatus,
            changedBy: req.user._id,
            changedAt: new Date(),
            note: note || `Delivery status updated to "${nextStatus}".`,
          },
        },
      },
      { returnDocument: 'after', runValidators: true }
    );

    if (!updated) {
      const error = new AppError('Delivery changed concurrently. Refresh and retry.', 409);
      error.code = 'CONCURRENT_UPDATE';
      return next(error);
    }

    // If delivery is started on a donor_dropoff allocation, move allocation to in_transit.
    if (nextStatus === 'in_transit') {
      await Allocation.findOneAndUpdate(
        { _id: updated.allocation, status: 'active' },
        {
          $set: { status: 'in_transit' },
          $push: {
            statusHistory: {
              status: 'in_transit',
              changedBy: req.user._id,
              changedAt: new Date(),
              note: 'Delivery entered transit.',
            },
          },
        },
        { returnDocument: 'after' }
      );
    }

    // Safely cancel parent allocation and release quantities when cancelling an un-delivered delivery.
    if (nextStatus === 'cancelled') {
      const cancelledAlloc = await Allocation.findOneAndUpdate(
        { _id: updated.allocation, status: { $in: ['active', 'in_transit'] } },
        {
          $set: {
            status: 'cancelled',
            cancelledBy: req.user._id,
            cancelledAt: new Date(),
            cancellationReason: note || 'Cancelled due to cancelled delivery.',
          },
          $push: {
            statusHistory: {
              status: 'cancelled',
              changedBy: req.user._id,
              changedAt: new Date(),
              note: note || 'Cancelled along with delivery; inventory released.',
            },
          },
        },
        { returnDocument: 'after' }
      );

      if (cancelledAlloc) {
        await Promise.all([
          releaseDonationQuantity({
            donationId: cancelledAlloc.donation,
            quantity: cancelledAlloc.quantity,
          }),
          releaseShelterRequestQuantity({
            requestId: cancelledAlloc.shelterRequest,
            quantity: cancelledAlloc.quantity,
          }),
        ]);
      }
    }

    await recordAuditLog({
      actor: req.user,
      action: `delivery.${nextStatus}`,
      entityType: 'Delivery',
      entityId: updated._id,
      metadata: {
        previousStatus: delivery.status,
        nextStatus,
      },
    });

    const populated = await populateDelivery(Delivery.findById(updated._id));
    return res.status(200).json({
      delivery: populated.toJSONForUser(getSerializationFlags(populated, req.user)),
    });
  } catch (error) {
    return next(error);
  }
}

export async function reportDeliveryException(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      const error = new AppError('Invalid delivery identifier.', 400);
      error.code = 'INVALID_ID';
      return next(error);
    }

    const validation = validateDeliveryExceptionInput(req.body);
    if (!validation.valid) {
      const error = new AppError('Validation failed for exception report.', 400, {
        fieldErrors: validation.errors,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    const delivery = await Delivery.findById(id).populate('shelter', 'manager');
    if (!delivery) {
      const error = new AppError('Delivery not found.', 404);
      error.code = 'NOT_FOUND';
      return next(error);
    }

    const isAdmin = req.user.role === 'admin';
    const isAssigned =
      delivery.assignedVolunteer &&
      delivery.assignedVolunteer.toString() === req.user._id.toString();
    const isShelterManager =
      req.user.role === 'shelter_manager' &&
      delivery.shelter?.manager?.toString() === req.user._id.toString();

    if (!isAdmin && !isAssigned && !isShelterManager) {
      const error = new AppError('You do not have permission to report an exception on this delivery.', 403);
      error.code = 'FORBIDDEN';
      return next(error);
    }

    if (!['in_transit', 'arrived'].includes(delivery.status)) {
      const error = new AppError(
        `Exceptions can only be reported when delivery is in_transit or arrived (current: "${delivery.status}").`,
        400
      );
      error.code = 'INVALID_STATUS_TRANSITION';
      return next(error);
    }

    const { reason, notes } = validation.data;
    const updated = await Delivery.findOneAndUpdate(
      { _id: delivery._id, status: delivery.status, version: delivery.version },
      {
        $set: {
          status: 'exception',
          exceptionReason: reason,
          exceptionNotes: notes,
        },
        $inc: { version: 1 },
        $push: {
          statusHistory: {
            status: 'exception',
            changedBy: req.user._id,
            changedAt: new Date(),
            note: notes || `Exception reported: ${reason}.`,
          },
        },
      },
      { returnDocument: 'after', runValidators: true }
    );

    if (!updated) {
      const error = new AppError('Delivery changed concurrently. Refresh and retry.', 409);
      error.code = 'CONCURRENT_UPDATE';
      return next(error);
    }

    await recordAuditLog({
      actor: req.user,
      action: 'delivery.exception_reported',
      entityType: 'Delivery',
      entityId: updated._id,
      metadata: { reason },
    });

    const populated = await populateDelivery(Delivery.findById(updated._id));
    return res.status(200).json({
      delivery: populated.toJSONForUser(getSerializationFlags(populated, req.user)),
    });
  } catch (error) {
    return next(error);
  }
}

export async function confirmDelivery(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      const error = new AppError('Invalid delivery identifier.', 400);
      error.code = 'INVALID_ID';
      return next(error);
    }

    const validation = validateConfirmDeliveryInput(req.body);
    if (!validation.valid) {
      const error = new AppError('Validation failed for delivery confirmation.', 400, {
        fieldErrors: validation.errors,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    const delivery = await Delivery.findById(id).populate('shelter', 'manager');
    if (!delivery) {
      const error = new AppError('Delivery not found.', 404);
      error.code = 'NOT_FOUND';
      return next(error);
    }

    const isAdmin = req.user.role === 'admin';
    const isShelterManager =
      req.user.role === 'shelter_manager' &&
      delivery.shelter?.manager?.toString() === req.user._id.toString();

    // Volunteers cannot self-confirm delivery handoffs!
    if (!isAdmin && !isShelterManager) {
      const error = new AppError(
        'Only the receiving shelter manager or an administrator may confirm delivery.',
        403
      );
      error.code = 'FORBIDDEN';
      return next(error);
    }

    if (!['arrived', 'exception'].includes(delivery.status)) {
      const error = new AppError(
        `Only arrived or exception deliveries can be confirmed (current: "${delivery.status}").`,
        400
      );
      error.code = 'INVALID_STATUS_TRANSITION';
      return next(error);
    }

    const { deliveredQuantity, recipientName, confirmationNote } = validation.data;
    if (deliveredQuantity > delivery.expectedQuantity) {
      const error = new AppError(
        `Delivered quantity (${deliveredQuantity}) cannot exceed allocated quantity (${delivery.expectedQuantity}).`,
        400
      );
      error.code = 'OVER_DELIVERY_REJECTED';
      return next(error);
    }

    // Atomic conditional lock prevents double-confirmation / double-counting quantities.
    const confirmed = await Delivery.findOneAndUpdate(
      {
        _id: delivery._id,
        status: delivery.status,
        version: delivery.version,
        inventoryApplied: false,
      },
      {
        $set: {
          status: 'delivered',
          deliveredQuantity,
          recipientName,
          confirmationNote,
          confirmedBy: req.user._id,
          confirmedAt: new Date(),
          inventoryApplied: true,
          inventoryAppliedQuantity: deliveredQuantity,
        },
        $inc: { version: 1 },
        $push: {
          statusHistory: {
            status: 'delivered',
            changedBy: req.user._id,
            changedAt: new Date(),
            note:
              confirmationNote ||
              `Confirmed delivery of ${deliveredQuantity}/${delivery.expectedQuantity} item(s).`,
          },
        },
      },
      { returnDocument: 'after', runValidators: true }
    );

    if (!confirmed) {
      const error = new AppError(
        'Delivery was already confirmed or updated concurrently.',
        409
      );
      error.code = 'CONCURRENT_UPDATE';
      return next(error);
    }

    const isFullAllocationDelivered = deliveredQuantity === delivery.expectedQuantity;

    try {
      await applyDeliveredInventory({
        delivery: confirmed,
        deliveredQuantity,
        actorId: req.user._id,
        isFullAllocationDelivered,
      });
    } catch (inventoryError) {
      // Revert the delivery lock cleanly so an operator can retry safely
      await Delivery.updateOne(
        { _id: confirmed._id, inventoryApplied: true },
        {
          $set: {
            status: delivery.status,
            deliveredQuantity: 0,
            inventoryApplied: false,
            inventoryAppliedQuantity: 0,
            confirmedBy: null,
            confirmedAt: null,
          },
        }
      ).catch(() => {});
      throw inventoryError;
    }

    await recordAuditLog({
      actor: req.user,
      action: 'delivery.confirmed',
      entityType: 'Delivery',
      entityId: confirmed._id,
      metadata: {
        expectedQuantity: confirmed.expectedQuantity,
        deliveredQuantity,
        partial: !isFullAllocationDelivered,
      },
    });

    const populated = await populateDelivery(Delivery.findById(confirmed._id));
    return res.status(200).json({
      delivery: populated.toJSONForUser(getSerializationFlags(populated, req.user)),
    });
  } catch (error) {
    return next(error);
  }
}

export async function getDeliveryReconciliation(_req, res, next) {
  try {
    const report = await reconcileAllInventory();
    return res.status(200).json({ reconciliation: report });
  } catch (error) {
    return next(error);
  }
}

async function loadAuthorizedDeliveryForGeo(id, user) {
  const delivery = await Delivery.findById(id).populate([
    { path: 'shelter', select: 'manager name address location locationMeta' },
    { path: 'donation', select: 'donor donorName pickupAddress location locationMeta' },
    { path: 'pickupJob', select: 'status pickupZone assignedVolunteer' },
    { path: 'assignedVolunteer', select: 'name' },
  ]);

  if (!delivery) {
    const error = new AppError('Delivery not found.', 404);
    error.code = 'NOT_FOUND';
    return { error };
  }

  const isAdmin = user.role === 'admin';
  const isAssigned = delivery.assignedVolunteer?._id?.toString() === user._id.toString();
  const isShelterManager =
    user.role === 'shelter_manager' && delivery.shelter?.manager?.toString() === user._id.toString();
  const isDonor =
    user.role === 'donor' && delivery.donation?.donor?.toString() === user._id.toString();

  if (!isAdmin && !isAssigned && !isShelterManager && !isDonor) {
    const error = new AppError('You do not have permission to view this delivery.', 403);
    error.code = 'FORBIDDEN';
    return { error };
  }

  return { delivery, isAdmin, isAssigned, isShelterManager, isDonor };
}

export async function getDeliveryNavigation(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      const error = new AppError('Invalid delivery identifier.', 400);
      error.code = 'INVALID_ID';
      return next(error);
    }

    const result = await loadAuthorizedDeliveryForGeo(id, req.user);
    if (result.error) return next(result.error);

    const { delivery, isAdmin, isAssigned, isShelterManager, isDonor } = result;
    const isActiveDelivery = ACTIVE_VOLUNTEER_STATUSES.has(delivery.status);
    const showPickupCoords =
      isAdmin ||
      isDonor ||
      (isAssigned &&
        (delivery.status === 'awaiting_pickup' ||
          (delivery.pickupJob &&
            ['accepted', 'assigned', 'en_route_pickup'].includes(delivery.pickupJob.status))));
    const showDestinationCoords = isAdmin || isShelterManager || (isAssigned && isActiveDelivery);

    const pickupCoords =
      showPickupCoords && isValidLngLat(delivery.donation?.location?.coordinates)
        ? delivery.donation.location.coordinates
        : null;
    const destCoords =
      showDestinationCoords && isValidLngLat(delivery.shelter?.location?.coordinates)
        ? delivery.shelter.location.coordinates
        : null;

    const pickupPoint = pickupCoords
      ? {
          label: delivery.donation?.donorName || 'Pickup location',
          address: delivery.donation?.pickupAddress || '',
          coordinates: pickupCoords,
          verifiedByUser: Boolean(delivery.donation?.locationMeta?.verifiedByUser),
        }
      : null;

    const destinationPoint = destCoords
      ? {
          label: delivery.shelter?.name || 'Shelter destination',
          address: delivery.shelter?.address || '',
          coordinates: destCoords,
          verifiedByUser: Boolean(delivery.shelter?.locationMeta?.verifiedByUser),
        }
      : null;

    const externalLinks = buildExternalNavigationLinks({
      origin: pickupCoords,
      destination: destCoords,
    });

    const pickupOnlyLinks = pickupCoords
      ? buildExternalNavigationLinks({ destination: pickupCoords })
      : { destinationOsm: null, destinationGoogleMaps: null };

    return res.status(200).json({
      navigation: {
        deliveryId: delivery._id.toString(),
        status: delivery.status,
        pickup: pickupPoint,
        destination: destinationPoint,
        hasPickupCoordinates: Boolean(pickupCoords),
        hasDestinationCoordinates: Boolean(destCoords),
        externalLinks: {
          ...externalLinks,
          pickupOsm: pickupOnlyLinks.destinationOsm,
          pickupGoogleMaps: pickupOnlyLinks.destinationGoogleMaps,
        },
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getDeliveryRoute(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      const error = new AppError('Invalid delivery identifier.', 400);
      error.code = 'INVALID_ID';
      return next(error);
    }

    const result = await loadAuthorizedDeliveryForGeo(id, req.user);
    if (result.error) return next(result.error);

    const { delivery, isAdmin, isAssigned } = result;
    const isActiveDelivery = ACTIVE_VOLUNTEER_STATUSES.has(delivery.status);

    // Only admin or the actively assigned volunteer may fetch the full pickup-to-shelter road route.
    if (!isAdmin && !(isAssigned && isActiveDelivery)) {
      const error = new AppError(
        'Road route access is restricted to administrators and the actively assigned volunteer.',
        403
      );
      error.code = 'FORBIDDEN';
      return next(error);
    }

    const origin = delivery.donation?.location?.coordinates;
    const destination = delivery.shelter?.location?.coordinates;

    if (!isValidLngLat(origin) || !isValidLngLat(destination)) {
      const error = new AppError(
        'Verified coordinates for both pickup and destination are required to calculate a driving route.',
        422
      );
      error.code = 'MISSING_COORDINATES';
      return next(error);
    }

    const route = await fetchDrivingRoute({ origin, destination });
    const externalLinks = buildExternalNavigationLinks({ origin, destination });

    return res.status(200).json({
      route,
      externalLinks,
    });
  } catch (error) {
    return next(error);
  }
}
