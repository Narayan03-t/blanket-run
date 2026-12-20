import mongoose from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import { Allocation } from '../models/Allocation.js';
import { Donation } from '../models/Donation.js';
import { PickupJob } from '../models/PickupJob.js';
import { Shelter } from '../models/Shelter.js';
import { ShelterRequest } from '../models/ShelterRequest.js';
import {
  compensateAllocationReservation,
  reconcileInventoryCounts,
  releaseDonationQuantity,
  releaseShelterRequestQuantity,
} from '../services/allocationService.js';
import { recordAuditLog } from '../utils/audit.js';
import {
  parseAllocationListQuery,
  validateCreateAllocationInput,
} from '../validators/allocationValidators.js';

export async function createAllocation(req, res, next) {
  let donationReserved = false;
  let requestReserved = false;
  let reservedDonationId = null;
  let reservedRequestId = null;
  let reservedQuantity = 0;

  try {
    const validation = validateCreateAllocationInput(req.body);
    if (!validation.valid) {
      const error = new AppError('Validation failed for allocation.', 400, {
        fieldErrors: validation.errors,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    const { donationId, shelterRequestId, quantity, fulfillmentMode, note } = validation.data;
    if (!mongoose.isValidObjectId(donationId) || !mongoose.isValidObjectId(shelterRequestId)) {
      const error = new AppError('Invalid donation or shelter request identifier.', 400);
      error.code = 'INVALID_ID';
      return next(error);
    }

    const [donation, shelterRequest] = await Promise.all([
      Donation.findById(donationId),
      ShelterRequest.findById(shelterRequestId),
    ]);

    if (!donation) {
      const error = new AppError('Donation not found.', 404);
      error.code = 'NOT_FOUND';
      return next(error);
    }
    if (!shelterRequest) {
      const error = new AppError('Shelter request not found.', 404);
      error.code = 'NOT_FOUND';
      return next(error);
    }

    const shelter = await Shelter.findById(shelterRequest.shelter);
    if (!shelter || shelter.verificationStatus !== 'verified' || !shelter.isActive) {
      const error = new AppError(
        'Cannot allocate to a shelter that is not verified and active.',
        409
      );
      error.code = 'SHELTER_NOT_VERIFIED';
      return next(error);
    }

    if (!['open', 'partially_fulfilled'].includes(shelterRequest.status)) {
      const error = new AppError(
        `Shelter request is not open for allocation (current status: "${shelterRequest.status}").`,
        409
      );
      error.code = 'REQUEST_NOT_OPEN';
      return next(error);
    }

    if (!['available', 'reserved'].includes(donation.status)) {
      const error = new AppError(
        `Donation is not available for allocation (current status: "${donation.status}").`,
        409
      );
      error.code = 'DONATION_NOT_AVAILABLE';
      return next(error);
    }

    if (donation.category !== shelterRequest.category) {
      const error = new AppError(
        `Category mismatch: donation is "${donation.category}" but request needs "${shelterRequest.category}".`,
        400
      );
      error.code = 'CATEGORY_MISMATCH';
      return next(error);
    }

    const remainingDonation = donation.quantity - (donation.allocatedQuantity || 0);
    if (quantity > remainingDonation) {
      const error = new AppError(
        `Requested allocation (${quantity}) exceeds donation remaining quantity (${remainingDonation}).`,
        409
      );
      error.code = 'INSUFFICIENT_DONATION_INVENTORY';
      return next(error);
    }

    const remainingRequest =
      shelterRequest.quantityRequested - (shelterRequest.quantityAllocated || 0);
    if (quantity > remainingRequest) {
      const error = new AppError(
        `Requested allocation (${quantity}) exceeds shelter request remaining quantity (${remainingRequest}).`,
        409
      );
      error.code = 'INSUFFICIENT_REQUEST_REMAINING';
      return next(error);
    }

    reservedDonationId = donation._id;
    reservedRequestId = shelterRequest._id;
    reservedQuantity = quantity;

    // Step 1: Atomic conditional reserve on Donation
    const updatedDonation = await Donation.findOneAndUpdate(
      {
        _id: donation._id,
        status: { $in: ['available', 'reserved'] },
        category: shelterRequest.category,
        $expr: {
          $lte: [
            { $add: [{ $ifNull: ['$allocatedQuantity', 0] }, quantity] },
            '$quantity',
          ],
        },
      },
      {
        $inc: { allocatedQuantity: quantity },
        $set: { status: 'reserved' },
      },
      { returnDocument: 'after' }
    );

    if (!updatedDonation) {
      const error = new AppError(
        'Insufficient remaining donation inventory due to a concurrent update.',
        409
      );
      error.code = 'INSUFFICIENT_DONATION_INVENTORY';
      return next(error);
    }
    donationReserved = true;

    // Step 2: Atomic conditional reserve on ShelterRequest
    const updatedRequest = await ShelterRequest.findOneAndUpdate(
      {
        _id: shelterRequest._id,
        status: { $in: ['open', 'partially_fulfilled'] },
        category: donation.category,
        $expr: {
          $lte: [
            { $add: [{ $ifNull: ['$quantityAllocated', 0] }, quantity] },
            '$quantityRequested',
          ],
        },
      },
      {
        $inc: { quantityAllocated: quantity },
        $set: { status: 'partially_fulfilled' },
      },
      { returnDocument: 'after' }
    );

    if (!updatedRequest) {
      await compensateAllocationReservation({
        donationReserved,
        requestReserved: false,
        donationId: reservedDonationId,
        requestId: reservedRequestId,
        quantity: reservedQuantity,
      });
      donationReserved = false;

      const error = new AppError(
        'Insufficient remaining shelter request quantity due to a concurrent update.',
        409
      );
      error.code = 'INSUFFICIENT_REQUEST_REMAINING';
      return next(error);
    }
    requestReserved = true;

    // Step 3: Create authoritative Allocation record
    const allocation = await Allocation.create({
      donation: donation._id,
      shelterRequest: shelterRequest._id,
      shelter: shelter._id,
      category: donation.category,
      quantity,
      fulfillmentMode,
      allocatedBy: req.user._id,
      status: 'active',
      statusHistory: [
        {
          status: 'active',
          changedBy: req.user._id,
          changedAt: new Date(),
          note: note || 'Inventory allocated to approved shelter request.',
        },
      ],
    });

    await recordAuditLog({
      actor: req.user,
      action: 'allocation.created',
      entityType: 'Allocation',
      entityId: allocation._id,
      metadata: {
        donationId: donation._id.toString(),
        shelterRequestId: shelterRequest._id.toString(),
        shelterId: shelter._id.toString(),
        category: allocation.category,
        quantity,
        fulfillmentMode,
      },
    });

    await allocation.populate([
      { path: 'donation', select: 'donorName category quantity allocatedQuantity status' },
      {
        path: 'shelterRequest',
        select: 'category quantityRequested quantityAllocated urgency status',
      },
      { path: 'shelter', select: 'name verificationStatus' },
    ]);

    return res.status(201).json({
      allocation: allocation.toResponseJSON(),
    });
  } catch (error) {
    if (donationReserved || requestReserved) {
      await compensateAllocationReservation({
        donationReserved,
        requestReserved,
        donationId: reservedDonationId,
        requestId: reservedRequestId,
        quantity: reservedQuantity,
      }).catch((rollbackError) => {
        console.error('[Allocation Compensation Error]', rollbackError);
      });
    }
    return next(error);
  }
}

export async function listAllocations(req, res, next) {
  try {
    const queryResult = parseAllocationListQuery(req.query);
    if (!queryResult.valid) {
      const error = new AppError('Invalid query parameters.', 400, {
        fieldErrors: queryResult.errors,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    const { page, limit, status } = queryResult.data;
    const filter = {};

    if (req.user.role === 'donor') {
      const ownDonations = await Donation.find({ donor: req.user._id }).select('_id');
      filter.donation = { $in: ownDonations.map((d) => d._id) };
    } else if (req.user.role === 'shelter_manager') {
      const ownShelter = await Shelter.findOne({ manager: req.user._id }).select('_id');
      if (!ownShelter) {
        return res.status(200).json({
          allocations: [],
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
    } else if (req.user.role !== 'admin') {
      const error = new AppError('Volunteers must access assigned work via pickup jobs.', 403);
      error.code = 'FORBIDDEN';
      return next(error);
    }

    if (status) {
      filter.status = status;
    }

    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      Allocation.find(filter)
        .populate('donation', 'donorName category quantity allocatedQuantity status')
        .populate('shelterRequest', 'category quantityRequested quantityAllocated urgency status')
        .populate('shelter', 'name verificationStatus')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      Allocation.countDocuments(filter),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));

    return res.status(200).json({
      allocations: items.map((item) => item.toResponseJSON({ includeHistory: req.user.role === 'admin' })),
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
          : req.user.role === 'donor'
            ? 'own_donations'
            : 'own_shelter',
    });
  } catch (error) {
    return next(error);
  }
}

export async function getAllocationById(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      const error = new AppError('Invalid allocation identifier.', 400);
      error.code = 'INVALID_ID';
      return next(error);
    }

    const allocation = await Allocation.findById(id)
      .populate('donation', 'donor donorName category quantity allocatedQuantity status')
      .populate('shelterRequest', 'category quantityRequested quantityAllocated urgency status')
      .populate('shelter', 'manager name verificationStatus');

    if (!allocation) {
      const error = new AppError('Allocation not found.', 404);
      error.code = 'NOT_FOUND';
      return next(error);
    }

    const isAdmin = req.user.role === 'admin';
    const isDonorOwner = allocation.donation?.donor?.toString() === req.user._id.toString();
    const isShelterOwner = allocation.shelter?.manager?.toString() === req.user._id.toString();

    if (!isAdmin && !isDonorOwner && !isShelterOwner) {
      const error = new AppError('You do not have permission to view this allocation.', 403);
      error.code = 'FORBIDDEN';
      return next(error);
    }

    return res.status(200).json({
      allocation: allocation.toResponseJSON({ includeHistory: isAdmin }),
    });
  } catch (error) {
    return next(error);
  }
}

export async function cancelAllocation(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      const error = new AppError('Invalid allocation identifier.', 400);
      error.code = 'INVALID_ID';
      return next(error);
    }

    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';

    const allocation = await Allocation.findById(id);
    if (!allocation) {
      const error = new AppError('Allocation not found.', 404);
      error.code = 'NOT_FOUND';
      return next(error);
    }

    if (allocation.status !== 'active') {
      const error = new AppError(
        `Only active allocations may be cancelled (current status: "${allocation.status}").`,
        409
      );
      error.code = 'INVALID_STATUS_TRANSITION';
      return next(error);
    }

    // Prevent cancelling if a linked pickup job has already been collected
    const linkedJob = await PickupJob.findOne({ allocation: allocation._id });
    if (linkedJob && linkedJob.status === 'picked_up') {
      const error = new AppError(
        'Cannot cancel allocation after pickup has already been collected.',
        409
      );
      error.code = 'PICKUP_ALREADY_COLLECTED';
      return next(error);
    }

    // Atomically lock allocation status to 'cancelled' first to prevent double-release races
    const cancelled = await Allocation.findOneAndUpdate(
      { _id: allocation._id, status: 'active' },
      {
        $set: {
          status: 'cancelled',
          cancelledBy: req.user._id,
          cancelledAt: new Date(),
          cancellationReason: reason,
        },
        $push: {
          statusHistory: {
            status: 'cancelled',
            changedBy: req.user._id,
            changedAt: new Date(),
            note: reason || 'Allocation cancelled and quantities released.',
          },
        },
      },
      { returnDocument: 'after' }
    );

    if (!cancelled) {
      const error = new AppError('Allocation was updated concurrently. Refresh and retry.', 409);
      error.code = 'CONCURRENT_UPDATE';
      return next(error);
    }

    // Cancel any open/uncollected linked pickup job
    if (linkedJob && linkedJob.status !== 'cancelled') {
      await PickupJob.findOneAndUpdate(
        { _id: linkedJob._id, status: { $nin: ['picked_up', 'cancelled'] } },
        {
          $set: {
            status: 'cancelled',
            cancelledAt: new Date(),
            cancellationReason: reason || 'Parent allocation was cancelled.',
          },
          $inc: { version: 1 },
          $push: {
            statusHistory: {
              status: 'cancelled',
              changedBy: req.user._id,
              changedAt: new Date(),
              note: reason || 'Cancelled because parent allocation was cancelled.',
            },
          },
        },
        { returnDocument: 'after' }
      );
    }

    const [donRelease, reqRelease] = await Promise.all([
      releaseDonationQuantity({ donationId: allocation.donation, quantity: allocation.quantity }),
      releaseShelterRequestQuantity({
        requestId: allocation.shelterRequest,
        quantity: allocation.quantity,
      }),
    ]);

    await recordAuditLog({
      actor: req.user,
      action: 'allocation.cancelled',
      entityType: 'Allocation',
      entityId: cancelled._id,
      metadata: {
        donationId: allocation.donation.toString(),
        shelterRequestId: allocation.shelterRequest.toString(),
        quantityReleased: allocation.quantity,
        donationReleased: donRelease.released,
        requestReleased: reqRelease.released,
        pickupJobCancelled: Boolean(linkedJob && linkedJob.status !== 'cancelled'),
      },
    });

    await cancelled.populate([
      { path: 'donation', select: 'donorName category quantity allocatedQuantity status' },
      {
        path: 'shelterRequest',
        select: 'category quantityRequested quantityAllocated urgency status',
      },
      { path: 'shelter', select: 'name verificationStatus' },
    ]);

    return res.status(200).json({
      allocation: cancelled.toResponseJSON(),
      releaseStatus: {
        donationReleased: donRelease.released,
        requestReleased: reqRelease.released,
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getAllocationReconciliation(_req, res, next) {
  try {
    const report = await reconcileInventoryCounts();
    return res.status(200).json({ reconciliation: report });
  } catch (error) {
    return next(error);
  }
}
