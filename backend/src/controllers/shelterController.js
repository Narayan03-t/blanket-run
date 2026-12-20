import mongoose from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import { Shelter } from '../models/Shelter.js';
import { recordAuditLog } from '../utils/audit.js';
import {
  ALLOWED_SHELTER_VERIFICATION_TRANSITIONS,
  escapeRegex,
  parseShelterListQuery,
  validateCreateShelterInput,
  validateShelterVerificationInput,
  validateUpdateShelterInput,
} from '../validators/shelterValidators.js';

function serializeShelterForUser(shelter, user) {
  const isAdmin = user.role === 'admin';
  const isOwner = shelter.manager?.toString() === user._id.toString();
  if (isAdmin || isOwner) {
    return shelter.toPrivateJSON();
  }
  return shelter.toPublicJSON();
}

export async function createShelter(req, res, next) {
  try {
    const validation = validateCreateShelterInput(req.body);
    if (!validation.valid) {
      const error = new AppError('Validation failed for shelter profile.', 400, {
        fieldErrors: validation.errors,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    const existing = await Shelter.findOne({ manager: req.user._id }).select('_id');
    if (existing) {
      const error = new AppError('A shelter profile already exists for this manager account.', 409);
      error.code = 'SHELTER_EXISTS';
      return next(error);
    }

    // Verification status is strictly server-controlled and starts as pending.
    const shelter = await Shelter.create({
      ...validation.data,
      manager: req.user._id,
      verificationStatus: 'pending',
      verificationNotes: '',
      verifiedBy: null,
      verifiedAt: null,
      isActive: true,
    });

    await recordAuditLog({
      actor: req.user,
      action: 'shelter.created',
      entityType: 'Shelter',
      entityId: shelter._id,
      metadata: { verificationStatus: shelter.verificationStatus },
    });

    return res.status(201).json({
      shelter: shelter.toPrivateJSON(),
    });
  } catch (error) {
    if (error.code === 11000) {
      const conflictError = new AppError(
        'A shelter profile already exists for this manager account.',
        409
      );
      conflictError.code = 'SHELTER_EXISTS';
      return next(conflictError);
    }
    return next(error);
  }
}

export async function getMyShelter(req, res, next) {
  try {
    const shelter = await Shelter.findOne({ manager: req.user._id });
    return res.status(200).json({
      shelter: shelter ? shelter.toPrivateJSON() : null,
    });
  } catch (error) {
    return next(error);
  }
}

export async function listShelters(req, res, next) {
  try {
    const queryResult = parseShelterListQuery(req.query);
    if (!queryResult.valid) {
      const error = new AppError('Invalid query parameters.', 400, {
        fieldErrors: queryResult.errors,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    const { page, limit, verificationStatus, search } = queryResult.data;
    const filter = {};

    if (req.user.role === 'admin') {
      if (verificationStatus) {
        filter.verificationStatus = verificationStatus;
      }
    } else if (req.user.role === 'shelter_manager') {
      // Managers see their own shelter (any status) plus verified active shelters redacted.
      if (verificationStatus) {
        filter.$and = [
          {
            $or: [
              { manager: req.user._id },
              { verificationStatus: 'verified', isActive: true },
            ],
          },
          { verificationStatus },
        ];
      } else {
        filter.$or = [
          { manager: req.user._id },
          { verificationStatus: 'verified', isActive: true },
        ];
      }
    } else {
      // Donors and volunteers only see verified active shelters in redacted public form.
      filter.verificationStatus = 'verified';
      filter.isActive = true;
    }

    if (search) {
      const safePattern = new RegExp(escapeRegex(search), 'i');
      const searchFilter =
        req.user.role === 'admin'
          ? { $or: [{ name: safePattern }, { address: safePattern }] }
          : { name: safePattern };
      if (filter.$and) {
        filter.$and.push(searchFilter);
      } else {
        filter.$and = [searchFilter];
      }
    }

    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      Shelter.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
      Shelter.countDocuments(filter),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));

    return res.status(200).json({
      shelters: items.map((item) => serializeShelterForUser(item, req.user)),
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
      scope: req.user.role === 'admin' ? 'all' : 'public_redacted',
    });
  } catch (error) {
    return next(error);
  }
}

export async function getShelterById(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      const error = new AppError('Invalid shelter identifier.', 400);
      error.code = 'INVALID_ID';
      return next(error);
    }

    const shelter = await Shelter.findById(id);
    if (!shelter) {
      const error = new AppError('Shelter not found.', 404);
      error.code = 'NOT_FOUND';
      return next(error);
    }

    const isAdmin = req.user.role === 'admin';
    const isOwner = shelter.manager?.toString() === req.user._id.toString();

    if (!isAdmin && !isOwner && (shelter.verificationStatus !== 'verified' || !shelter.isActive)) {
      const error = new AppError('You do not have permission to view this shelter.', 403);
      error.code = 'FORBIDDEN';
      return next(error);
    }

    return res.status(200).json({
      shelter: serializeShelterForUser(shelter, req.user),
    });
  } catch (error) {
    return next(error);
  }
}

export async function updateShelter(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      const error = new AppError('Invalid shelter identifier.', 400);
      error.code = 'INVALID_ID';
      return next(error);
    }

    const validation = validateUpdateShelterInput(req.body);
    if (!validation.valid) {
      const error = new AppError('Validation failed for shelter update.', 400, {
        fieldErrors: validation.errors,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    const shelter = await Shelter.findById(id);
    if (!shelter) {
      const error = new AppError('Shelter not found.', 404);
      error.code = 'NOT_FOUND';
      return next(error);
    }

    const isAdmin = req.user.role === 'admin';
    const isOwner = shelter.manager?.toString() === req.user._id.toString();

    if (!isAdmin && !isOwner) {
      const error = new AppError('You can only update your own shelter profile.', 403);
      error.code = 'FORBIDDEN';
      return next(error);
    }

    const $set = { ...validation.updates };
    const $unset = Object.fromEntries(validation.unsetFields.map((field) => [field, 1]));

    // If a non-admin manager changes material identity/location fields on a verified shelter,
    // revert verificationStatus to pending to prevent verification bypass.
    const changedMaterialField =
      (validation.updates.name !== undefined && validation.updates.name !== shelter.name) ||
      (validation.updates.address !== undefined && validation.updates.address !== shelter.address) ||
      validation.updates.location !== undefined ||
      validation.unsetFields.includes('location');

    let revertedToPending = false;
    if (!isAdmin && shelter.verificationStatus === 'verified' && changedMaterialField) {
      $set.verificationStatus = 'pending';
      $set.verifiedBy = null;
      $set.verifiedAt = null;
      $set.verificationNotes = 'Re-verification required after profile address/name/location update.';
      revertedToPending = true;
    }

    const updateDoc = {};
    if (Object.keys($set).length > 0) updateDoc.$set = $set;
    if (Object.keys($unset).length > 0) updateDoc.$unset = $unset;

    const updated = await Shelter.findByIdAndUpdate(shelter._id, updateDoc, {
      returnDocument: 'after',
      runValidators: true,
    });

    if (revertedToPending) {
      await recordAuditLog({
        actor: req.user,
        action: 'shelter.reverification_required',
        entityType: 'Shelter',
        entityId: shelter._id,
        metadata: { previousStatus: 'verified', nextStatus: 'pending' },
      });
    }

    return res.status(200).json({
      shelter: updated.toPrivateJSON(),
      reverificationRequired: revertedToPending,
    });
  } catch (error) {
    return next(error);
  }
}

export async function verifyShelter(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      const error = new AppError('Invalid shelter identifier.', 400);
      error.code = 'INVALID_ID';
      return next(error);
    }

    const validation = validateShelterVerificationInput(req.body);
    if (!validation.valid) {
      const error = new AppError('Validation failed for shelter verification.', 400, {
        fieldErrors: validation.errors,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    const shelter = await Shelter.findById(id);
    if (!shelter) {
      const error = new AppError('Shelter not found.', 404);
      error.code = 'NOT_FOUND';
      return next(error);
    }

    const { verificationStatus, verificationNotes } = validation.data;
    if (shelter.verificationStatus === verificationStatus) {
      const error = new AppError(`Shelter is already "${verificationStatus}".`, 400);
      error.code = 'INVALID_STATUS_TRANSITION';
      return next(error);
    }

    const allowedNext = ALLOWED_SHELTER_VERIFICATION_TRANSITIONS[shelter.verificationStatus] || [];
    if (!allowedNext.includes(verificationStatus)) {
      const error = new AppError(
        `Cannot transition shelter from "${shelter.verificationStatus}" to "${verificationStatus}".`,
        400
      );
      error.code = 'INVALID_STATUS_TRANSITION';
      return next(error);
    }

    const updated = await Shelter.findOneAndUpdate(
      { _id: shelter._id, verificationStatus: shelter.verificationStatus },
      {
        $set: {
          verificationStatus,
          verificationNotes,
          verifiedBy: req.user._id,
          verifiedAt: new Date(),
        },
      },
      { returnDocument: 'after', runValidators: true }
    );

    if (!updated) {
      const error = new AppError('Shelter verification status changed concurrently. Retry.', 409);
      error.code = 'CONCURRENT_UPDATE';
      return next(error);
    }

    await recordAuditLog({
      actor: req.user,
      action: `shelter.${verificationStatus}`,
      entityType: 'Shelter',
      entityId: updated._id,
      metadata: {
        previousStatus: shelter.verificationStatus,
        nextStatus: verificationStatus,
      },
    });

    return res.status(200).json({
      shelter: updated.toPrivateJSON(),
    });
  } catch (error) {
    return next(error);
  }
}
