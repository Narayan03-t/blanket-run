import mongoose from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import { VOLUNTEER_VERIFICATION_STATUSES, VolunteerProfile } from '../models/VolunteerProfile.js';
import { recordAuditLog } from '../utils/audit.js';
import {
  validateVolunteerProfileInput,
  validateVolunteerVerificationInput,
} from '../validators/pickupValidators.js';

export async function getMyVolunteerProfile(req, res, next) {
  try {
    const profile = await VolunteerProfile.findOne({ user: req.user._id }).populate(
      'user',
      'name email role'
    );
    return res.status(200).json({
      profile: profile ? profile.toPrivateJSON() : null,
    });
  } catch (error) {
    return next(error);
  }
}

export async function upsertMyVolunteerProfile(req, res, next) {
  try {
    const validation = validateVolunteerProfileInput(req.body);
    if (!validation.valid) {
      const error = new AppError('Validation failed for volunteer profile.', 400, {
        fieldErrors: validation.errors,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    const existing = await VolunteerProfile.findOne({ user: req.user._id });
    if (!existing) {
      // Verification status is strictly server-controlled and starts as pending.
      const created = await VolunteerProfile.create({
        ...validation.data,
        user: req.user._id,
        verificationStatus: 'pending',
        verifiedBy: null,
        verifiedAt: null,
      });
      await created.populate('user', 'name email role');
      return res.status(201).json({ profile: created.toPrivateJSON() });
    }

    const updated = await VolunteerProfile.findByIdAndUpdate(
      existing._id,
      { $set: validation.data },
      { returnDocument: 'after', runValidators: true }
    ).populate('user', 'name email role');

    return res.status(200).json({ profile: updated.toPrivateJSON() });
  } catch (error) {
    return next(error);
  }
}

export async function listVolunteerProfiles(req, res, next) {
  try {
    const status =
      typeof req.query.verificationStatus === 'string'
        ? req.query.verificationStatus.trim().toLowerCase()
        : '';

    if (status && !VOLUNTEER_VERIFICATION_STATUSES.includes(status)) {
      const error = new AppError('Invalid verificationStatus filter.', 400);
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    const filter = status ? { verificationStatus: status } : {};
    const profiles = await VolunteerProfile.find(filter)
      .populate('user', 'name email role')
      .sort({ createdAt: -1 })
      .limit(50);

    return res.status(200).json({
      volunteers: profiles.map((p) => p.toPrivateJSON()),
    });
  } catch (error) {
    return next(error);
  }
}

export async function verifyVolunteerProfile(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      const error = new AppError('Invalid volunteer profile identifier.', 400);
      error.code = 'INVALID_ID';
      return next(error);
    }

    const validation = validateVolunteerVerificationInput(req.body);
    if (!validation.valid) {
      const error = new AppError('Validation failed for volunteer verification.', 400, {
        fieldErrors: validation.errors,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    const profile = await VolunteerProfile.findById(id);
    if (!profile) {
      const error = new AppError('Volunteer profile not found.', 404);
      error.code = 'NOT_FOUND';
      return next(error);
    }

    const { verificationStatus, verificationNotes } = validation.data;
    const updated = await VolunteerProfile.findByIdAndUpdate(
      profile._id,
      {
        $set: {
          verificationStatus,
          verificationNotes,
          verifiedBy: req.user._id,
          verifiedAt: new Date(),
        },
      },
      { returnDocument: 'after', runValidators: true }
    ).populate('user', 'name email role');

    await recordAuditLog({
      actor: req.user,
      action: `volunteer.${verificationStatus}`,
      entityType: 'VolunteerProfile',
      entityId: updated._id,
      metadata: {
        userId: updated.user?._id?.toString() || '',
        previousStatus: profile.verificationStatus,
        nextStatus: verificationStatus,
      },
    });

    return res.status(200).json({ profile: updated.toPrivateJSON() });
  } catch (error) {
    return next(error);
  }
}
