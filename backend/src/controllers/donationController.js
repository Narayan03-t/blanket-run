import mongoose from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import { Donation, DONATION_CATEGORIES, DONATION_STATUSES } from '../models/Donation.js';
import {
  ALLOWED_STATUS_TRANSITIONS,
  canTransitionDonationStatus,
  escapeRegex,
  parseDonationListQuery,
  validateCreateDonationInput,
  validateStatusUpdateInput,
} from '../validators/donationValidators.js';

function serializeForUser(donation, user) {
  const isAdmin = user.role === 'admin';
  const isOwner = donation.donor?.toString() === user._id.toString();

  if (isAdmin || isOwner) {
    return donation.toPrivateJSON();
  }
  return donation.toRedactedJSON();
}

export async function createDonation(req, res, next) {
  try {
    const validation = validateCreateDonationInput(req.body);
    if (!validation.valid) {
      const error = new AppError('Validation failed for donation submission.', 400, {
        fieldErrors: validation.errors,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    const payload = validation.data;
    const donation = await Donation.create({
      ...payload,
      donor: req.user._id,
      allocatedQuantity: 0,
      fulfilledQuantity: 0,
      status: 'available',
      statusHistory: [
        {
          status: 'available',
          changedBy: req.user._id,
          changedAt: new Date(),
          note: 'Donation registered.',
        },
      ],
    });

    return res.status(201).json({
      donation: donation.toPrivateJSON(),
    });
  } catch (error) {
    return next(error);
  }
}

export async function listDonations(req, res, next) {
  try {
    const queryResult = parseDonationListQuery(req.query);
    if (!queryResult.valid) {
      const error = new AppError('Invalid query parameters.', 400, {
        fieldErrors: queryResult.errors,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    const { page, limit, category, status, search } = queryResult.data;
    const filter = {};

    // Strict ownership scoping: donors see only their own records
    if (req.user.role === 'donor') {
      filter.donor = req.user._id;
    }

    if (category) {
      filter.category = category;
    }

    if (status) {
      filter.status = status;
    }

    if (search) {
      const safePattern = new RegExp(escapeRegex(search), 'i');
      const searchClauses = [{ donorName: safePattern }, { notes: safePattern }];
      // Never allow searching private pickupAddress for non-owner/non-admin roles
      if (req.user.role === 'donor' || req.user.role === 'admin') {
        searchClauses.push({ pickupAddress: safePattern });
      }
      filter.$or = searchClauses;
    }

    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      Donation.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
      Donation.countDocuments(filter),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));

    return res.status(200).json({
      donations: items.map((item) => serializeForUser(item, req.user)),
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
      scope: req.user.role === 'donor' ? 'own' : req.user.role === 'admin' ? 'all' : 'redacted',
    });
  } catch (error) {
    return next(error);
  }
}

export async function getDonationById(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      const error = new AppError('Invalid donation identifier.', 400);
      error.code = 'INVALID_ID';
      return next(error);
    }

    const donation = await Donation.findById(id);
    if (!donation) {
      const error = new AppError('Donation not found.', 404);
      error.code = 'NOT_FOUND';
      return next(error);
    }

    const isOwner = donation.donor?.toString() === req.user._id.toString();
    if (req.user.role === 'donor' && !isOwner) {
      const error = new AppError('You do not have permission to access this donation.', 403);
      error.code = 'FORBIDDEN';
      return next(error);
    }

    return res.status(200).json({
      donation: serializeForUser(donation, req.user),
      allowedTransitions:
        req.user.role === 'admin'
          ? ALLOWED_STATUS_TRANSITIONS[donation.status] || []
          : req.user.role === 'donor' && isOwner && donation.status === 'available'
            ? ['cancelled']
            : [],
    });
  } catch (error) {
    return next(error);
  }
}

export async function updateDonationStatus(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      const error = new AppError('Invalid donation identifier.', 400);
      error.code = 'INVALID_ID';
      return next(error);
    }

    const validation = validateStatusUpdateInput(req.body);
    if (!validation.valid) {
      const error = new AppError('Validation failed for status update.', 400, {
        fieldErrors: validation.errors,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    const donation = await Donation.findById(id);
    if (!donation) {
      const error = new AppError('Donation not found.', 404);
      error.code = 'NOT_FOUND';
      return next(error);
    }

    const isOwner = donation.donor?.toString() === req.user._id.toString();
    if (req.user.role === 'donor' && !isOwner) {
      const error = new AppError('You can only update your own donations.', 403);
      error.code = 'FORBIDDEN';
      return next(error);
    }

    const permission = canTransitionDonationStatus({
      currentStatus: donation.status,
      nextStatus: validation.data.status,
      userRole: req.user.role,
      isOwner,
    });

    if (!permission.allowed) {
      const error = new AppError(permission.message, permission.statusCode);
      error.code = permission.code;
      return next(error);
    }

    if (
      validation.data.status === 'cancelled' &&
      (donation.allocatedQuantity || 0) > 0
    ) {
      const error = new AppError(
        'Allocated donations cannot be cancelled directly. Cancel the active allocation(s) first.',
        409
      );
      error.code = 'ALLOCATED_DONATION_LOCKED';
      return next(error);
    }

    const updatedDonation = await Donation.findOneAndUpdate(
      { _id: donation._id, status: donation.status },
      {
        $set: { status: validation.data.status },
        $push: {
          statusHistory: {
            status: validation.data.status,
            changedBy: req.user._id,
            changedAt: new Date(),
            note: validation.data.note || `Status changed from ${donation.status} to ${validation.data.status}.`,
          },
        },
      },
      { returnDocument: 'after', runValidators: true }
    );

    if (!updatedDonation) {
      const error = new AppError(
        'Donation status was changed concurrently. Refresh and try again.',
        409
      );
      error.code = 'CONCURRENT_UPDATE';
      return next(error);
    }

    return res.status(200).json({
      donation: serializeForUser(updatedDonation, req.user),
    });
  } catch (error) {
    return next(error);
  }
}

export async function getDonationSummary(req, res, next) {
  try {
    const matchStage = req.user.role === 'donor' ? { donor: req.user._id } : {};

    const [totals, statusRows, categoryRows] = await Promise.all([
      Donation.aggregate([
        { $match: matchStage },
        {
          $group: {
            _id: null,
            totalDonations: { $sum: 1 },
            totalItems: { $sum: '$quantity' },
          },
        },
      ]),
      Donation.aggregate([
        { $match: matchStage },
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 },
            items: { $sum: '$quantity' },
          },
        },
      ]),
      Donation.aggregate([
        { $match: matchStage },
        {
          $group: {
            _id: '$category',
            count: { $sum: 1 },
            items: { $sum: '$quantity' },
          },
        },
      ]),
    ]);

    const byStatus = Object.fromEntries(DONATION_STATUSES.map((status) => [status, 0]));
    for (const row of statusRows) {
      if (row._id in byStatus) {
        byStatus[row._id] = row.count;
      }
    }

    const byCategory = Object.fromEntries(DONATION_CATEGORIES.map((category) => [category, 0]));
    for (const row of categoryRows) {
      if (row._id in byCategory) {
        byCategory[row._id] = row.items;
      }
    }

    return res.status(200).json({
      summary: {
        scope: req.user.role === 'donor' ? 'own' : 'all',
        totalDonations: totals[0]?.totalDonations || 0,
        totalItems: totals[0]?.totalItems || 0,
        byStatus,
        byCategory,
      },
    });
  } catch (error) {
    return next(error);
  }
}
