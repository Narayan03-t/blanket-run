import mongoose from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import { Allocation } from '../models/Allocation.js';
import { Donation } from '../models/Donation.js';
import { PickupJob } from '../models/PickupJob.js';
import { Shelter } from '../models/Shelter.js';
import { User } from '../models/User.js';
import { VolunteerProfile } from '../models/VolunteerProfile.js';
import { recordAuditLog } from '../utils/audit.js';
import {
  buildExternalNavigationLinks,
  isValidLngLat,
} from '../services/routingService.js';
import {
  ALLOWED_PICKUP_TRANSITIONS,
  parsePickupListQuery,
  validateCreatePickupJobInput,
  validatePickupStatusInput,
} from '../validators/pickupValidators.js';

const ACTIVE_PRIVATE_STATUSES = new Set(['accepted', 'assigned', 'en_route_pickup']);

function canSeePrivatePickupDetails(job, user) {
  if (user.role === 'admin') return true;
  if (
    user.role === 'volunteer' &&
    job.assignedVolunteer &&
    (job.assignedVolunteer._id?.toString() || job.assignedVolunteer.toString()) ===
      user._id.toString() &&
    ACTIVE_PRIVATE_STATUSES.has(job.status)
  ) {
    return true;
  }
  return false;
}

export async function createPickupJob(req, res, next) {
  try {
    const validation = validateCreatePickupJobInput(req.body);
    if (!validation.valid) {
      const error = new AppError('Validation failed for pickup job.', 400, {
        fieldErrors: validation.errors,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    const { allocationId, pickupZone, scheduledWindow, note } = validation.data;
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

    if (allocation.status !== 'active') {
      const error = new AppError(
        `Pickup jobs can only be created for active allocations (current status: "${allocation.status}").`,
        409
      );
      error.code = 'ALLOCATION_NOT_ACTIVE';
      return next(error);
    }

    if (allocation.fulfillmentMode !== 'volunteer_pickup') {
      const error = new AppError(
        'Pickup jobs can only be created for allocations with fulfillmentMode "volunteer_pickup".',
        400
      );
      error.code = 'INVALID_FULFILLMENT_MODE';
      return next(error);
    }

    const existing = await PickupJob.findOne({ allocation: allocation._id }).select('_id');
    if (existing) {
      const error = new AppError('A pickup job already exists for this allocation.', 409);
      error.code = 'PICKUP_JOB_EXISTS';
      return next(error);
    }

    const job = await PickupJob.create({
      allocation: allocation._id,
      donation: allocation.donation,
      shelter: allocation.shelter,
      assignedVolunteer: null,
      pickupZone,
      ...(scheduledWindow ? { scheduledWindow } : {}),
      status: 'open',
      version: 0,
      statusHistory: [
        {
          status: 'open',
          changedBy: req.user._id,
          changedAt: new Date(),
          note: note || 'Pickup job published for verified volunteers.',
        },
      ],
    });

    await recordAuditLog({
      actor: req.user,
      action: 'pickup_job.created',
      entityType: 'PickupJob',
      entityId: job._id,
      metadata: {
        allocationId: allocation._id.toString(),
        pickupZone,
      },
    });

    await job.populate([
      { path: 'allocation', select: 'category quantity fulfillmentMode status' },
      { path: 'shelter', select: 'name' },
      { path: 'donation', select: 'donorName contactEmail contactPhone pickupAddress notes location' },
    ]);

    return res.status(201).json({
      pickupJob: job.toJSONForUser({ includePrivatePickupDetails: true, includeHistory: true }),
    });
  } catch (error) {
    if (error.code === 11000) {
      const conflictError = new AppError('A pickup job already exists for this allocation.', 409);
      conflictError.code = 'PICKUP_JOB_EXISTS';
      return next(conflictError);
    }
    return next(error);
  }
}

export async function listPickupJobs(req, res, next) {
  try {
    const queryResult = parsePickupListQuery(req.query);
    if (!queryResult.valid) {
      const error = new AppError('Invalid query parameters.', 400, {
        fieldErrors: queryResult.errors,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    const { page, limit, status, mine } = queryResult.data;
    const filter = {};

    if (req.user.role === 'admin') {
      if (status) filter.status = status;
    } else if (req.user.role === 'volunteer') {
      const profile = await VolunteerProfile.findOne({ user: req.user._id });
      const isVerified = profile?.verificationStatus === 'verified';

      if (mine) {
        filter.assignedVolunteer = req.user._id;
        if (status) filter.status = status;
      } else {
        if (!isVerified) {
          return res.status(200).json({
            pickupJobs: [],
            pagination: {
              page,
              limit,
              total: 0,
              totalPages: 1,
              hasNextPage: false,
              hasPrevPage: false,
            },
            scope: 'unverified_volunteer',
            message: 'Your volunteer profile must be verified by an admin to view open pickup jobs.',
          });
        }
        filter.$or = [
          { assignedVolunteer: req.user._id },
          { status: 'open', assignedVolunteer: null },
        ];
        if (status) {
          filter.$and = [{ status }];
        }
      }
    } else if (req.user.role === 'shelter_manager') {
      const ownShelter = await Shelter.findOne({ manager: req.user._id }).select('_id');
      if (!ownShelter) {
        return res.status(200).json({
          pickupJobs: [],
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
      if (status) filter.status = status;
    } else {
      const error = new AppError('Donors are not authorized to browse pickup jobs.', 403);
      error.code = 'FORBIDDEN';
      return next(error);
    }

    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      PickupJob.find(filter)
        .populate('allocation', 'category quantity fulfillmentMode status')
        .populate('shelter', 'name')
        .populate('assignedVolunteer', 'name')
        .populate('donation', 'donorName contactEmail contactPhone pickupAddress notes location')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      PickupJob.countDocuments(filter),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));

    return res.status(200).json({
      pickupJobs: items.map((job) =>
        job.toJSONForUser({
          includePrivatePickupDetails: canSeePrivatePickupDetails(job, req.user),
          includeHistory: req.user.role === 'admin',
        })
      ),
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

export async function getPickupJobById(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      const error = new AppError('Invalid pickup job identifier.', 400);
      error.code = 'INVALID_ID';
      return next(error);
    }

    const job = await PickupJob.findById(id)
      .populate('allocation', 'category quantity fulfillmentMode status')
      .populate('shelter', 'manager name')
      .populate('assignedVolunteer', 'name')
      .populate('donation', 'donorName contactEmail contactPhone pickupAddress notes location');

    if (!job) {
      const error = new AppError('Pickup job not found.', 404);
      error.code = 'NOT_FOUND';
      return next(error);
    }

    const isAdmin = req.user.role === 'admin';
    const isAssigned =
      job.assignedVolunteer?._id?.toString() === req.user._id.toString();
    const isShelterManager =
      req.user.role === 'shelter_manager' &&
      job.shelter?.manager?.toString() === req.user._id.toString();

    let isVerifiedVolunteerViewingOpen = false;
    if (req.user.role === 'volunteer' && job.status === 'open' && !job.assignedVolunteer) {
      const profile = await VolunteerProfile.findOne({ user: req.user._id }).select(
        'verificationStatus'
      );
      isVerifiedVolunteerViewingOpen = profile?.verificationStatus === 'verified';
    }

    if (!isAdmin && !isAssigned && !isShelterManager && !isVerifiedVolunteerViewingOpen) {
      const error = new AppError('You do not have permission to view this pickup job.', 403);
      error.code = 'FORBIDDEN';
      return next(error);
    }

    const includePrivate = canSeePrivatePickupDetails(job, req.user);
    if (includePrivate && req.user.role === 'volunteer') {
      await recordAuditLog({
        actor: req.user,
        action: 'pii.revealed',
        entityType: 'PickupJob',
        entityId: job._id,
        metadata: { reason: 'active_assigned_pickup' },
      });
    }

    return res.status(200).json({
      pickupJob: job.toJSONForUser({
        includePrivatePickupDetails: includePrivate,
        includeHistory: isAdmin || isAssigned,
      }),
    });
  } catch (error) {
    return next(error);
  }
}

export async function claimPickupJob(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      const error = new AppError('Invalid pickup job identifier.', 400);
      error.code = 'INVALID_ID';
      return next(error);
    }

    const profile = await VolunteerProfile.findOne({ user: req.user._id });
    if (!profile || profile.verificationStatus !== 'verified') {
      const error = new AppError(
        'Only verified volunteers may claim pickup jobs.',
        403
      );
      error.code = 'VOLUNTEER_NOT_VERIFIED';
      return next(error);
    }

    if (!profile.isAvailable) {
      const error = new AppError(
        'Set your availability to available before claiming a pickup job.',
        409
      );
      error.code = 'VOLUNTEER_UNAVAILABLE';
      return next(error);
    }

    const existingJob = await PickupJob.findById(id).populate('allocation', 'quantity status');
    if (!existingJob) {
      const error = new AppError('Pickup job not found.', 404);
      error.code = 'NOT_FOUND';
      return next(error);
    }

    if (existingJob.allocation?.status !== 'active') {
      const error = new AppError('Parent allocation is no longer active.', 409);
      error.code = 'ALLOCATION_NOT_ACTIVE';
      return next(error);
    }

    if ((existingJob.allocation?.quantity || 0) > profile.maxItemCapacity) {
      const error = new AppError(
        `Pickup quantity (${existingJob.allocation.quantity}) exceeds your configured capacity (${profile.maxItemCapacity}).`,
        409
      );
      error.code = 'CAPACITY_EXCEEDED';
      return next(error);
    }

    // Atomic conditional claim prevents two volunteers from claiming the same open job.
    const claimed = await PickupJob.findOneAndUpdate(
      { _id: existingJob._id, status: 'open', assignedVolunteer: null },
      {
        $set: {
          status: 'accepted',
          assignedVolunteer: req.user._id,
          acceptedAt: new Date(),
        },
        $inc: { version: 1 },
        $push: {
          statusHistory: {
            status: 'accepted',
            changedBy: req.user._id,
            changedAt: new Date(),
            note: 'Volunteer claimed pickup job.',
          },
        },
      },
      { returnDocument: 'after', runValidators: true }
    );

    if (!claimed) {
      const error = new AppError(
        'This pickup job was already claimed or is no longer open.',
        409
      );
      error.code = 'PICKUP_ALREADY_CLAIMED';
      return next(error);
    }

    await recordAuditLog({
      actor: req.user,
      action: 'pickup_job.claimed',
      entityType: 'PickupJob',
      entityId: claimed._id,
      metadata: { allocationId: claimed.allocation.toString() },
    });

    await claimed.populate([
      { path: 'allocation', select: 'category quantity fulfillmentMode status' },
      { path: 'shelter', select: 'name' },
      { path: 'assignedVolunteer', select: 'name' },
      { path: 'donation', select: 'donorName contactEmail contactPhone pickupAddress notes location' },
    ]);

    return res.status(200).json({
      pickupJob: claimed.toJSONForUser({
        includePrivatePickupDetails: true,
        includeHistory: true,
      }),
    });
  } catch (error) {
    return next(error);
  }
}

export async function assignPickupJob(req, res, next) {
  try {
    const { id } = req.params;
    const volunteerUserId =
      typeof req.body?.volunteerUserId === 'string' ? req.body.volunteerUserId.trim() : '';
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 300) : '';

    if (!mongoose.isValidObjectId(id) || !mongoose.isValidObjectId(volunteerUserId)) {
      const error = new AppError('Valid pickup job ID and volunteerUserId are required.', 400);
      error.code = 'INVALID_ID';
      return next(error);
    }

    const [job, targetUser, profile] = await Promise.all([
      PickupJob.findById(id).populate('allocation', 'quantity status'),
      User.findById(volunteerUserId),
      VolunteerProfile.findOne({ user: volunteerUserId }),
    ]);

    if (!job) {
      const error = new AppError('Pickup job not found.', 404);
      error.code = 'NOT_FOUND';
      return next(error);
    }

    if (['picked_up', 'cancelled'].includes(job.status)) {
      const error = new AppError(`Cannot reassign a job in status "${job.status}".`, 409);
      error.code = 'INVALID_STATUS_TRANSITION';
      return next(error);
    }

    if (!targetUser || targetUser.role !== 'volunteer' || !targetUser.isActive) {
      const error = new AppError('Target user must be an active volunteer account.', 400);
      error.code = 'INVALID_VOLUNTEER';
      return next(error);
    }

    if (!profile || profile.verificationStatus !== 'verified') {
      const error = new AppError('Only verified volunteers may be assigned pickup jobs.', 409);
      error.code = 'VOLUNTEER_NOT_VERIFIED';
      return next(error);
    }

    const updated = await PickupJob.findOneAndUpdate(
      { _id: job._id, status: job.status, version: job.version },
      {
        $set: {
          status: 'assigned',
          assignedVolunteer: targetUser._id,
          acceptedAt: new Date(),
        },
        $inc: { version: 1 },
        $push: {
          statusHistory: {
            status: 'assigned',
            changedBy: req.user._id,
            changedAt: new Date(),
            note: note || 'Assigned by administrator.',
          },
        },
      },
      { returnDocument: 'after', runValidators: true }
    );

    if (!updated) {
      const error = new AppError('Pickup job changed concurrently. Refresh and retry.', 409);
      error.code = 'CONCURRENT_UPDATE';
      return next(error);
    }

    await recordAuditLog({
      actor: req.user,
      action: 'pickup_job.assigned',
      entityType: 'PickupJob',
      entityId: updated._id,
      metadata: {
        previousVolunteerId: job.assignedVolunteer?.toString() || null,
        assignedVolunteerId: targetUser._id.toString(),
      },
    });

    await updated.populate([
      { path: 'allocation', select: 'category quantity fulfillmentMode status' },
      { path: 'shelter', select: 'name' },
      { path: 'assignedVolunteer', select: 'name' },
      { path: 'donation', select: 'donorName contactEmail contactPhone pickupAddress notes location' },
    ]);

    return res.status(200).json({
      pickupJob: updated.toJSONForUser({ includePrivatePickupDetails: true, includeHistory: true }),
    });
  } catch (error) {
    return next(error);
  }
}

export async function updatePickupJobStatus(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      const error = new AppError('Invalid pickup job identifier.', 400);
      error.code = 'INVALID_ID';
      return next(error);
    }

    const validation = validatePickupStatusInput(req.body);
    if (!validation.valid) {
      const error = new AppError('Validation failed for pickup status update.', 400, {
        fieldErrors: validation.errors,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    const job = await PickupJob.findById(id);
    if (!job) {
      const error = new AppError('Pickup job not found.', 404);
      error.code = 'NOT_FOUND';
      return next(error);
    }

    const isAdmin = req.user.role === 'admin';
    const isAssigned =
      job.assignedVolunteer && job.assignedVolunteer.toString() === req.user._id.toString();

    if (!isAdmin && !isAssigned) {
      const error = new AppError('Only the assigned volunteer or an admin can update this job.', 403);
      error.code = 'FORBIDDEN';
      return next(error);
    }

    const { status: nextStatus, note } = validation.data;
    const allowedNext = ALLOWED_PICKUP_TRANSITIONS[job.status] || [];
    if (!allowedNext.includes(nextStatus)) {
      const error = new AppError(
        `Cannot transition pickup job from "${job.status}" to "${nextStatus}".`,
        400
      );
      error.code = 'INVALID_STATUS_TRANSITION';
      return next(error);
    }

    // Only admins can cancel a pickup job permanently; volunteers release back to 'open'.
    if (!isAdmin && nextStatus === 'cancelled') {
      const error = new AppError(
        'Volunteers may release a claimed job back to "open" rather than cancelling it.',
        403
      );
      error.code = 'FORBIDDEN';
      return next(error);
    }

    const setFields = { status: nextStatus };
    if (nextStatus === 'open') {
      setFields.assignedVolunteer = null;
      setFields.acceptedAt = null;
    } else if (nextStatus === 'picked_up') {
      setFields.pickedUpAt = new Date();
    } else if (nextStatus === 'cancelled') {
      setFields.cancelledAt = new Date();
      setFields.cancellationReason = note;
    }

    const updated = await PickupJob.findOneAndUpdate(
      { _id: job._id, status: job.status, version: job.version },
      {
        $set: setFields,
        $inc: { version: 1 },
        $push: {
          statusHistory: {
            status: nextStatus,
            changedBy: req.user._id,
            changedAt: new Date(),
            note: note || `Pickup status changed to "${nextStatus}".`,
          },
        },
      },
      { returnDocument: 'after', runValidators: true }
    );

    if (!updated) {
      const error = new AppError('Pickup job changed concurrently. Refresh and retry.', 409);
      error.code = 'CONCURRENT_UPDATE';
      return next(error);
    }

    if (nextStatus === 'picked_up') {
      await Promise.all([
        Allocation.findOneAndUpdate(
          { _id: updated.allocation, status: 'active' },
          {
            $set: { status: 'in_transit' },
            $push: {
              statusHistory: {
                status: 'in_transit',
                changedBy: req.user._id,
                changedAt: new Date(),
                note: 'Pickup collected by assigned volunteer.',
              },
            },
          },
          { returnDocument: 'after' }
        ),
        Donation.findOneAndUpdate(
          { _id: updated.donation, status: { $in: ['available', 'reserved'] } },
          {
            $set: { status: 'collected' },
            $push: {
              statusHistory: {
                status: 'collected',
                changedBy: req.user._id,
                changedAt: new Date(),
                note: 'Donation collected by assigned volunteer.',
              },
            },
          },
          { returnDocument: 'after' }
        ),
      ]);
    }

    await recordAuditLog({
      actor: req.user,
      action:
        nextStatus === 'open' ? 'pickup_job.released' : `pickup_job.${nextStatus}`,
      entityType: 'PickupJob',
      entityId: updated._id,
      metadata: {
        previousStatus: job.status,
        nextStatus,
      },
    });

    await updated.populate([
      { path: 'allocation', select: 'category quantity fulfillmentMode status' },
      { path: 'shelter', select: 'name' },
      { path: 'assignedVolunteer', select: 'name' },
      { path: 'donation', select: 'donorName contactEmail contactPhone pickupAddress notes location' },
    ]);

    return res.status(200).json({
      pickupJob: updated.toJSONForUser({
        includePrivatePickupDetails: canSeePrivatePickupDetails(updated, req.user),
        includeHistory: true,
      }),
    });
  } catch (error) {
    return next(error);
  }
}

export async function getPickupJobNavigation(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      const error = new AppError('Invalid pickup job identifier.', 400);
      error.code = 'INVALID_ID';
      return next(error);
    }

    const job = await PickupJob.findById(id).populate(
      'donation',
      'donorName pickupAddress location locationMeta'
    );
    if (!job) {
      const error = new AppError('Pickup job not found.', 404);
      error.code = 'NOT_FOUND';
      return next(error);
    }

    if (!canSeePrivatePickupDetails(job, req.user)) {
      const error = new AppError(
        'Pickup coordinates are visible only to administrators and the actively assigned volunteer.',
        403
      );
      error.code = 'FORBIDDEN';
      return next(error);
    }

    const pickupCoords = isValidLngLat(job.donation?.location?.coordinates)
      ? job.donation.location.coordinates
      : null;
    const links = pickupCoords
      ? buildExternalNavigationLinks({ destination: pickupCoords })
      : { destinationOsm: null, destinationGoogleMaps: null };

    return res.status(200).json({
      navigation: {
        pickupJobId: job._id.toString(),
        status: job.status,
        hasPickupCoordinates: Boolean(pickupCoords),
        pickup: pickupCoords
          ? {
              label: job.donation?.donorName || 'Pickup location',
              address: job.donation?.pickupAddress || '',
              coordinates: pickupCoords,
              verifiedByUser: Boolean(job.donation?.locationMeta?.verifiedByUser),
            }
          : null,
        externalLinks: {
          pickupOsm: links.destinationOsm,
          pickupGoogleMaps: links.destinationGoogleMaps,
        },
      },
    });
  } catch (error) {
    return next(error);
  }
}
