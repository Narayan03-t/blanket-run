import mongoose from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import { Shelter } from '../models/Shelter.js';
import { REQUEST_STATUSES, REQUEST_URGENCIES, ShelterRequest } from '../models/ShelterRequest.js';
import { recordAuditLog } from '../utils/audit.js';
import {
  ALLOWED_REQUEST_TRANSITIONS,
  escapeRegex,
  parseShelterRequestListQuery,
  validateCreateShelterRequestInput,
  validateShelterRequestReviewInput,
  validateUpdateShelterRequestInput,
} from '../validators/shelterValidators.js';

export async function createShelterRequest(req, res, next) {
  try {
    const validation = validateCreateShelterRequestInput(req.body);
    if (!validation.valid) {
      const error = new AppError('Validation failed for shelter request.', 400, {
        fieldErrors: validation.errors,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    let shelter;
    if (req.user.role === 'admin' && validation.data.shelterId) {
      if (!mongoose.isValidObjectId(validation.data.shelterId)) {
        const error = new AppError('Invalid shelter identifier.', 400);
        error.code = 'INVALID_ID';
        return next(error);
      }
      shelter = await Shelter.findById(validation.data.shelterId);
    } else {
      shelter = await Shelter.findOne({ manager: req.user._id });
    }

    if (!shelter) {
      const error = new AppError(
        'Create a shelter profile before submitting supply requests.',
        400
      );
      error.code = 'SHELTER_REQUIRED';
      return next(error);
    }

    if (shelter.verificationStatus !== 'verified' || !shelter.isActive) {
      const error = new AppError(
        'Only verified, active shelters may submit supply requests.',
        403
      );
      error.code = 'SHELTER_NOT_VERIFIED';
      return next(error);
    }

    const request = await ShelterRequest.create({
      shelter: shelter._id,
      createdBy: req.user._id,
      category: validation.data.category,
      quantityRequested: validation.data.quantityRequested,
      quantityAllocated: 0,
      quantityDelivered: 0,
      urgency: validation.data.urgency,
      ...(validation.data.neededBy ? { neededBy: validation.data.neededBy } : {}),
      notes: validation.data.notes,
      status: 'pending_approval',
      statusHistory: [
        {
          status: 'pending_approval',
          changedBy: req.user._id,
          changedAt: new Date(),
          note: 'Supply request submitted for admin approval.',
        },
      ],
    });

    await recordAuditLog({
      actor: req.user,
      action: 'shelter_request.created',
      entityType: 'ShelterRequest',
      entityId: request._id,
      metadata: {
        shelterId: shelter._id.toString(),
        category: request.category,
        quantityRequested: request.quantityRequested,
        urgency: request.urgency,
      },
    });

    return res.status(201).json({
      request: request.toResponseJSON({ shelterDoc: shelter }),
    });
  } catch (error) {
    return next(error);
  }
}

export async function listShelterRequests(req, res, next) {
  try {
    const queryResult = parseShelterRequestListQuery(req.query);
    if (!queryResult.valid) {
      const error = new AppError('Invalid query parameters.', 400, {
        fieldErrors: queryResult.errors,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    const { page, limit, category, status, urgency, search, shelterId } = queryResult.data;
    const filter = {};

    if (req.user.role === 'shelter_manager') {
      const ownShelter = await Shelter.findOne({ manager: req.user._id }).select('_id');
      if (!ownShelter) {
        return res.status(200).json({
          requests: [],
          pagination: {
            page,
            limit,
            total: 0,
            totalPages: 1,
            hasNextPage: false,
            hasPrevPage: false,
          },
          scope: 'own',
        });
      }
      filter.shelter = ownShelter._id;
      if (status) filter.status = status;
    } else if (req.user.role === 'admin') {
      if (shelterId) {
        if (!mongoose.isValidObjectId(shelterId)) {
          const error = new AppError('Invalid shelterId filter.', 400);
          error.code = 'INVALID_ID';
          return next(error);
        }
        filter.shelter = shelterId;
      }
      if (status) filter.status = status;
    } else {
      // Donors and volunteers only see open/partially_fulfilled requests from verified active shelters
      const verifiedShelters = await Shelter.find({
        verificationStatus: 'verified',
        isActive: true,
      }).select('_id');
      filter.shelter = { $in: verifiedShelters.map((s) => s._id) };
      if (status && ['open', 'partially_fulfilled'].includes(status)) {
        filter.status = status;
      } else if (status) {
        // Non-privileged roles cannot list pending/rejected/cancelled/fulfilled private requests
        return res.status(200).json({
          requests: [],
          pagination: {
            page,
            limit,
            total: 0,
            totalPages: 1,
            hasNextPage: false,
            hasPrevPage: false,
          },
          scope: 'public_active',
        });
      } else {
        filter.status = { $in: ['open', 'partially_fulfilled'] };
      }
    }

    if (category) filter.category = category;
    if (urgency) filter.urgency = urgency;

    if (search) {
      const safePattern = new RegExp(escapeRegex(search), 'i');
      const matchingShelters = await Shelter.find({
        name: safePattern,
        ...(req.user.role === 'admin' ? {} : { verificationStatus: 'verified', isActive: true }),
      }).select('_id');
      const shelterMatchIds = matchingShelters.map((s) => s._id);

      const orClauses = [{ notes: safePattern }];
      if (shelterMatchIds.length > 0 && !filter.shelter) {
        orClauses.push({ shelter: { $in: shelterMatchIds } });
      }
      filter.$or = orClauses;
    }

    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      ShelterRequest.find(filter)
        .populate('shelter', 'name verificationStatus isActive')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      ShelterRequest.countDocuments(filter),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));
    const includeHistory = req.user.role === 'admin' || req.user.role === 'shelter_manager';

    return res.status(200).json({
      requests: items.map((item) => item.toResponseJSON({ includeHistory })),
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
      scope:
        req.user.role === 'admin'
          ? 'all'
          : req.user.role === 'shelter_manager'
            ? 'own'
            : 'public_active',
    });
  } catch (error) {
    return next(error);
  }
}

export async function getShelterRequestById(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      const error = new AppError('Invalid request identifier.', 400);
      error.code = 'INVALID_ID';
      return next(error);
    }

    const request = await ShelterRequest.findById(id).populate(
      'shelter',
      'manager name verificationStatus isActive'
    );
    if (!request) {
      const error = new AppError('Shelter request not found.', 404);
      error.code = 'NOT_FOUND';
      return next(error);
    }

    const isAdmin = req.user.role === 'admin';
    const isOwner = request.shelter?.manager?.toString() === req.user._id.toString();

    if (!isAdmin && !isOwner) {
      const isPubliclyVisible =
        ['open', 'partially_fulfilled'].includes(request.status) &&
        request.shelter?.verificationStatus === 'verified' &&
        request.shelter?.isActive === true;
      if (!isPubliclyVisible) {
        const error = new AppError('You do not have permission to view this request.', 403);
        error.code = 'FORBIDDEN';
        return next(error);
      }
    }

    return res.status(200).json({
      request: request.toResponseJSON({ includeHistory: isAdmin || isOwner }),
    });
  } catch (error) {
    return next(error);
  }
}

export async function updateShelterRequest(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      const error = new AppError('Invalid request identifier.', 400);
      error.code = 'INVALID_ID';
      return next(error);
    }

    const validation = validateUpdateShelterRequestInput(req.body);
    if (!validation.valid) {
      const error = new AppError('Validation failed for request update.', 400, {
        fieldErrors: validation.errors,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    const request = await ShelterRequest.findById(id).populate(
      'shelter',
      'manager name verificationStatus isActive'
    );
    if (!request) {
      const error = new AppError('Shelter request not found.', 404);
      error.code = 'NOT_FOUND';
      return next(error);
    }

    const isAdmin = req.user.role === 'admin';
    const isOwner = request.shelter?.manager?.toString() === req.user._id.toString();
    if (!isAdmin && !isOwner) {
      const error = new AppError('You can only update your own shelter requests.', 403);
      error.code = 'FORBIDDEN';
      return next(error);
    }

    if (['fulfilled', 'rejected', 'cancelled'].includes(request.status)) {
      const error = new AppError(`Cannot edit a request in status "${request.status}".`, 400);
      error.code = 'INVALID_STATUS_TRANSITION';
      return next(error);
    }

    if (
      validation.updates.category !== undefined &&
      validation.updates.category !== request.category &&
      (request.status !== 'pending_approval' || (request.quantityAllocated || 0) > 0)
    ) {
      const error = new AppError(
        'Category can only be changed while pending approval with no allocations.',
        400
      );
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    if (
      validation.updates.quantityRequested !== undefined &&
      validation.updates.quantityRequested < (request.quantityAllocated || 0)
    ) {
      const error = new AppError(
        `Requested quantity cannot be lower than already allocated quantity (${request.quantityAllocated}).`,
        400
      );
      error.code = 'QUANTITY_INVARIANT_VIOLATION';
      return next(error);
    }

    const updateDoc = {};
    if (Object.keys(validation.updates).length > 0) updateDoc.$set = validation.updates;
    if (validation.unsetFields.length > 0) {
      updateDoc.$unset = Object.fromEntries(validation.unsetFields.map((f) => [f, 1]));
    }

    const updated = await ShelterRequest.findByIdAndUpdate(request._id, updateDoc, {
      returnDocument: 'after',
      runValidators: true,
    }).populate('shelter', 'name verificationStatus isActive');

    return res.status(200).json({
      request: updated.toResponseJSON(),
    });
  } catch (error) {
    return next(error);
  }
}

export async function reviewShelterRequest(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      const error = new AppError('Invalid request identifier.', 400);
      error.code = 'INVALID_ID';
      return next(error);
    }

    const validation = validateShelterRequestReviewInput(req.body);
    if (!validation.valid) {
      const error = new AppError('Validation failed for request review.', 400, {
        fieldErrors: validation.errors,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    const request = await ShelterRequest.findById(id).populate(
      'shelter',
      'name verificationStatus isActive'
    );
    if (!request) {
      const error = new AppError('Shelter request not found.', 404);
      error.code = 'NOT_FOUND';
      return next(error);
    }

    const { decision, nextStatus, note } = validation.data;
    const allowedNext = ALLOWED_REQUEST_TRANSITIONS[request.status] || [];
    if (request.status !== 'pending_approval' || !allowedNext.includes(nextStatus)) {
      const error = new AppError(
        `Cannot ${decision} a request in status "${request.status}".`,
        400
      );
      error.code = 'INVALID_STATUS_TRANSITION';
      return next(error);
    }

    if (
      decision === 'approve' &&
      (request.shelter?.verificationStatus !== 'verified' || !request.shelter?.isActive)
    ) {
      const error = new AppError(
        'Cannot approve a request for a shelter that is no longer verified and active.',
        409
      );
      error.code = 'SHELTER_NOT_VERIFIED';
      return next(error);
    }

    const now = new Date();
    const setFields =
      decision === 'approve'
        ? {
            status: 'open',
            approvedBy: req.user._id,
            approvedAt: now,
          }
        : {
            status: 'rejected',
            rejectedBy: req.user._id,
            rejectedAt: now,
            rejectionReason: note,
          };

    const updated = await ShelterRequest.findOneAndUpdate(
      { _id: request._id, status: 'pending_approval' },
      {
        $set: setFields,
        $push: {
          statusHistory: {
            status: nextStatus,
            changedBy: req.user._id,
            changedAt: now,
            note: note || (decision === 'approve' ? 'Request approved.' : 'Request rejected.'),
          },
        },
      },
      { returnDocument: 'after', runValidators: true }
    ).populate('shelter', 'name verificationStatus isActive');

    if (!updated) {
      const error = new AppError('Request status changed concurrently. Refresh and retry.', 409);
      error.code = 'CONCURRENT_UPDATE';
      return next(error);
    }

    await recordAuditLog({
      actor: req.user,
      action: decision === 'approve' ? 'shelter_request.approved' : 'shelter_request.rejected',
      entityType: 'ShelterRequest',
      entityId: updated._id,
      metadata: {
        shelterId: request.shelter._id.toString(),
        previousStatus: request.status,
        nextStatus,
      },
    });

    return res.status(200).json({
      request: updated.toResponseJSON(),
    });
  } catch (error) {
    return next(error);
  }
}

export async function cancelShelterRequest(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      const error = new AppError('Invalid request identifier.', 400);
      error.code = 'INVALID_ID';
      return next(error);
    }

    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 300) : '';

    const request = await ShelterRequest.findById(id).populate(
      'shelter',
      'manager name verificationStatus isActive'
    );
    if (!request) {
      const error = new AppError('Shelter request not found.', 404);
      error.code = 'NOT_FOUND';
      return next(error);
    }

    const isAdmin = req.user.role === 'admin';
    const isOwner = request.shelter?.manager?.toString() === req.user._id.toString();
    if (!isAdmin && !isOwner) {
      const error = new AppError('You can only cancel your own shelter requests.', 403);
      error.code = 'FORBIDDEN';
      return next(error);
    }

    const allowedNext = ALLOWED_REQUEST_TRANSITIONS[request.status] || [];
    if (!allowedNext.includes('cancelled')) {
      const error = new AppError(`Cannot cancel a request in status "${request.status}".`, 400);
      error.code = 'INVALID_STATUS_TRANSITION';
      return next(error);
    }

    if ((request.quantityAllocated || 0) > 0) {
      const error = new AppError(
        'Cannot cancel a request that already has allocated donations.',
        409
      );
      error.code = 'ALLOCATED_REQUEST_LOCKED';
      return next(error);
    }

    const updated = await ShelterRequest.findOneAndUpdate(
      { _id: request._id, status: request.status, quantityAllocated: 0 },
      {
        $set: { status: 'cancelled' },
        $push: {
          statusHistory: {
            status: 'cancelled',
            changedBy: req.user._id,
            changedAt: new Date(),
            note: note || 'Request cancelled.',
          },
        },
      },
      { returnDocument: 'after', runValidators: true }
    ).populate('shelter', 'name verificationStatus isActive');

    if (!updated) {
      const error = new AppError('Request changed concurrently. Refresh and retry.', 409);
      error.code = 'CONCURRENT_UPDATE';
      return next(error);
    }

    await recordAuditLog({
      actor: req.user,
      action: 'shelter_request.cancelled',
      entityType: 'ShelterRequest',
      entityId: updated._id,
      metadata: {
        shelterId: request.shelter._id.toString(),
        previousStatus: request.status,
      },
    });

    return res.status(200).json({
      request: updated.toResponseJSON(),
    });
  } catch (error) {
    return next(error);
  }
}

export async function getShelterRequestSummary(req, res, next) {
  try {
    let matchStage = {};

    if (req.user.role === 'shelter_manager') {
      const ownShelter = await Shelter.findOne({ manager: req.user._id }).select('_id');
      if (!ownShelter) {
        return res.status(200).json({
          summary: {
            scope: 'own',
            totalRequests: 0,
            openRequests: 0,
            pendingApproval: 0,
            totalRequestedItems: 0,
            totalAllocatedItems: 0,
            totalDeliveredItems: 0,
            byStatus: Object.fromEntries(REQUEST_STATUSES.map((s) => [s, 0])),
            byUrgency: Object.fromEntries(REQUEST_URGENCIES.map((u) => [u, 0])),
          },
        });
      }
      matchStage = { shelter: ownShelter._id };
    } else if (req.user.role !== 'admin') {
      const verifiedShelters = await Shelter.find({
        verificationStatus: 'verified',
        isActive: true,
      }).select('_id');
      matchStage = {
        shelter: { $in: verifiedShelters.map((s) => s._id) },
        status: { $in: ['open', 'partially_fulfilled'] },
      };
    }

    const [totals, statusRows, urgencyRows] = await Promise.all([
      ShelterRequest.aggregate([
        { $match: matchStage },
        {
          $group: {
            _id: null,
            totalRequests: { $sum: 1 },
            totalRequestedItems: { $sum: '$quantityRequested' },
            totalAllocatedItems: { $sum: '$quantityAllocated' },
            totalDeliveredItems: { $sum: '$quantityDelivered' },
          },
        },
      ]),
      ShelterRequest.aggregate([
        { $match: matchStage },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      ShelterRequest.aggregate([
        { $match: matchStage },
        { $group: { _id: '$urgency', count: { $sum: 1 } } },
      ]),
    ]);

    const byStatus = Object.fromEntries(REQUEST_STATUSES.map((s) => [s, 0]));
    for (const row of statusRows) {
      if (row._id in byStatus) byStatus[row._id] = row.count;
    }

    const byUrgency = Object.fromEntries(REQUEST_URGENCIES.map((u) => [u, 0]));
    for (const row of urgencyRows) {
      if (row._id in byUrgency) byUrgency[row._id] = row.count;
    }

    return res.status(200).json({
      summary: {
        scope:
          req.user.role === 'admin'
            ? 'all'
            : req.user.role === 'shelter_manager'
              ? 'own'
              : 'public_active',
        totalRequests: totals[0]?.totalRequests || 0,
        openRequests: (byStatus.open || 0) + (byStatus.partially_fulfilled || 0),
        pendingApproval: byStatus.pending_approval || 0,
        totalRequestedItems: totals[0]?.totalRequestedItems || 0,
        totalAllocatedItems: totals[0]?.totalAllocatedItems || 0,
        totalDeliveredItems: totals[0]?.totalDeliveredItems || 0,
        byStatus,
        byUrgency,
      },
    });
  } catch (error) {
    return next(error);
  }
}
