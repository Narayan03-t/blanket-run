import mongoose from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import { ALLOCATION_STATUSES, Allocation } from '../models/Allocation.js';
import { AuditLog } from '../models/AuditLog.js';
import { DELIVERY_STATUSES, Delivery } from '../models/Delivery.js';
import { DONATION_STATUSES, Donation } from '../models/Donation.js';
import { PICKUP_JOB_STATUSES, PickupJob } from '../models/PickupJob.js';
import { Session } from '../models/Session.js';
import { SHELTER_VERIFICATION_STATUSES, Shelter } from '../models/Shelter.js';
import { REQUEST_STATUSES, ShelterRequest } from '../models/ShelterRequest.js';
import { USER_ROLES, User } from '../models/User.js';
import { withSystemLock } from '../services/systemLock.js';
import { recordAuditLog } from '../utils/audit.js';
import {
  escapeRegex,
  parseAdminAuditQuery,
  parseAdminUsersQuery,
  validateAdminRoleUpdateInput,
  validateAdminUserStatusInput,
} from '../validators/adminValidators.js';

function buildStatusMap(enumValues, rows) {
  const map = Object.fromEntries(enumValues.map((value) => [value, 0]));
  let total = 0;
  for (const row of rows) {
    if (row._id in map) {
      map[row._id] = row.count;
    }
    total += row.count;
  }
  return { total, byStatus: map };
}

async function assertActiveAdminActor(actorId) {
  const actorUser = await User.findById(actorId).select('role isActive');
  if (!actorUser || !actorUser.isActive) {
    const error = new AppError('Administrator account is no longer active.', 401);
    error.code = 'AUTHENTICATION_REQUIRED';
    throw error;
  }
  if (actorUser.role !== 'admin') {
    const error = new AppError('Administrator privileges are required.', 403);
    error.code = 'FORBIDDEN';
    throw error;
  }
}

export async function getAdminOverview(_req, res, next) {
  try {
    const [
      userRoleRows,
      userActiveRows,
      shelterRows,
      donationRows,
      requestRows,
      allocationRows,
      pickupRows,
      deliveryRows,
      recentAuditDocs,
    ] = await Promise.all([
      User.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }]),
      User.aggregate([{ $group: { _id: '$isActive', count: { $sum: 1 } } }]),
      Shelter.aggregate([{ $group: { _id: '$verificationStatus', count: { $sum: 1 } } }]),
      Donation.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      ShelterRequest.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      Allocation.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      PickupJob.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      Delivery.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      AuditLog.find({})
        .populate('actor', 'name')
        .sort({ createdAt: -1, _id: -1 })
        .limit(10)
        .lean(),
    ]);

    const userRoles = buildStatusMap(USER_ROLES, userRoleRows);
    let activeUsers = 0;
    let inactiveUsers = 0;
    for (const row of userActiveRows) {
      if (row._id === true) activeUsers = row.count;
      else if (row._id === false) inactiveUsers = row.count;
    }

    const shelters = buildStatusMap(SHELTER_VERIFICATION_STATUSES, shelterRows);
    const donations = buildStatusMap(DONATION_STATUSES, donationRows);
    const shelterRequests = buildStatusMap(REQUEST_STATUSES, requestRows);
    const allocations = buildStatusMap(ALLOCATION_STATUSES, allocationRows);
    const pickupJobs = buildStatusMap(PICKUP_JOB_STATUSES, pickupRows);
    const deliveries = buildStatusMap(DELIVERY_STATUSES, deliveryRows);

    const recentAudit = recentAuditDocs.map((entry) => ({
      id: entry._id.toString(),
      actorId: entry.actor?._id?.toString() || entry.actor?.toString() || '',
      actorName: entry.actor?.name || 'System user',
      actorRole: entry.actorRole,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId?.toString() || '',
      metadata: entry.metadata || {},
      createdAt: entry.createdAt,
    }));

    return res.status(200).json({
      overview: {
        generatedAt: new Date().toISOString(),
        users: {
          total: userRoles.total,
          active: activeUsers,
          inactive: inactiveUsers,
          byRole: userRoles.byStatus,
        },
        shelters: {
          total: shelters.total,
          byVerificationStatus: shelters.byStatus,
        },
        donations,
        shelterRequests,
        allocations,
        pickupJobs,
        deliveries,
        recentAudit,
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function listAdminUsers(req, res, next) {
  try {
    const queryResult = parseAdminUsersQuery(req.query);
    if (!queryResult.valid) {
      const error = new AppError('Invalid query parameters.', 400, {
        fieldErrors: queryResult.errors,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    const { page, limit, role, isActive, search } = queryResult.data;
    const filter = {};

    if (role) filter.role = role;
    if (typeof isActive === 'boolean') filter.isActive = isActive;
    if (search) {
      const safePattern = new RegExp(escapeRegex(search), 'i');
      filter.$or = [{ name: safePattern }, { email: safePattern }];
    }

    const skip = (page - 1) * limit;
    const [users, total] = await Promise.all([
      User.find(filter)
        .select('name email role isActive createdAt updatedAt')
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit),
      User.countDocuments(filter),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));

    return res.status(200).json({
      users: users.map((user) => user.toSafeJSON()),
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function updateAdminUserRole(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      const error = new AppError('Invalid user identifier.', 400);
      error.code = 'INVALID_ID';
      return next(error);
    }

    const validation = validateAdminRoleUpdateInput(req.body);
    if (!validation.valid) {
      const error = new AppError('Validation failed for role update.', 400, {
        fieldErrors: validation.errors,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    const { role: nextRole, reason } = validation.data;
    const result = await withSystemLock('admin_membership', async () => {
      await assertActiveAdminActor(req.user._id);

      const targetUser = await User.findById(id).select(
        'name email role isActive createdAt updatedAt'
      );
      if (!targetUser) {
        const error = new AppError('User not found.', 404);
        error.code = 'NOT_FOUND';
        throw error;
      }

      if (targetUser.role === nextRole) {
        const error = new AppError(`User already has role "${nextRole}".`, 400);
        error.code = 'ROLE_UNCHANGED';
        throw error;
      }

      const isSelf = targetUser._id.toString() === req.user._id.toString();
      if (isSelf && nextRole !== 'admin') {
        const error = new AppError('Administrators cannot remove their own admin role.', 409);
        error.code = 'SELF_DEMOTION_BLOCKED';
        throw error;
      }

      if (targetUser.role === 'admin' && targetUser.isActive && nextRole !== 'admin') {
        const activeAdmins = await User.countDocuments({ role: 'admin', isActive: true });
        if (activeAdmins <= 1) {
          const error = new AppError('Cannot demote the last active administrator.', 409);
          error.code = 'LAST_ADMIN_PROTECTED';
          throw error;
        }
      }

      const updated = await User.findOneAndUpdate(
        { _id: targetUser._id, role: targetUser.role },
        { $set: { role: nextRole } },
        { returnDocument: 'after', runValidators: true }
      ).select('name email role isActive createdAt updatedAt');

      if (!updated) {
        const error = new AppError('User role changed concurrently. Refresh and retry.', 409);
        error.code = 'CONCURRENT_UPDATE';
        throw error;
      }

      // Revoke existing sessions so new authorization role takes effect immediately.
      const revokedSessions = await Session.deleteMany({ user: updated._id });

      await recordAuditLog({
        actor: req.user,
        action: 'user.role_changed',
        entityType: 'User',
        entityId: updated._id,
        metadata: {
          previousRole: targetUser.role,
          nextRole,
          sessionsRevoked: revokedSessions.deletedCount || 0,
          ...(reason ? { reason } : {}),
        },
      });

      return { updated, sessionsRevoked: revokedSessions.deletedCount || 0 };
    });

    return res.status(200).json({
      user: result.updated.toSafeJSON(),
      sessionsRevoked: result.sessionsRevoked,
    });
  } catch (error) {
    return next(error);
  }
}

export async function updateAdminUserStatus(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      const error = new AppError('Invalid user identifier.', 400);
      error.code = 'INVALID_ID';
      return next(error);
    }

    const validation = validateAdminUserStatusInput(req.body);
    if (!validation.valid) {
      const error = new AppError('Validation failed for account status update.', 400, {
        fieldErrors: validation.errors,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    const { isActive: nextIsActive, reason } = validation.data;
    const result = await withSystemLock('admin_membership', async () => {
      await assertActiveAdminActor(req.user._id);

      const targetUser = await User.findById(id).select(
        'name email role isActive createdAt updatedAt'
      );
      if (!targetUser) {
        const error = new AppError('User not found.', 404);
        error.code = 'NOT_FOUND';
        throw error;
      }

      if (targetUser.isActive === nextIsActive) {
        const error = new AppError(
          `User account is already ${nextIsActive ? 'active' : 'inactive'}.`,
          400
        );
        error.code = 'STATUS_UNCHANGED';
        throw error;
      }

      const isSelf = targetUser._id.toString() === req.user._id.toString();
      if (isSelf && !nextIsActive) {
        const error = new AppError('Administrators cannot deactivate their own account.', 409);
        error.code = 'SELF_DEACTIVATION_BLOCKED';
        throw error;
      }

      if (targetUser.role === 'admin' && targetUser.isActive && !nextIsActive) {
        const activeAdmins = await User.countDocuments({ role: 'admin', isActive: true });
        if (activeAdmins <= 1) {
          const error = new AppError('Cannot deactivate the last active administrator.', 409);
          error.code = 'LAST_ADMIN_PROTECTED';
          throw error;
        }
      }

      const updated = await User.findOneAndUpdate(
        { _id: targetUser._id, isActive: targetUser.isActive },
        { $set: { isActive: nextIsActive } },
        { returnDocument: 'after', runValidators: true }
      ).select('name email role isActive createdAt updatedAt');

      if (!updated) {
        const error = new AppError('User status changed concurrently. Refresh and retry.', 409);
        error.code = 'CONCURRENT_UPDATE';
        throw error;
      }

      let sessionsRevoked = 0;
      if (!nextIsActive) {
        const revoked = await Session.deleteMany({ user: updated._id });
        sessionsRevoked = revoked.deletedCount || 0;
      }

      await recordAuditLog({
        actor: req.user,
        action: nextIsActive ? 'user.reactivated' : 'user.deactivated',
        entityType: 'User',
        entityId: updated._id,
        metadata: {
          previousIsActive: targetUser.isActive,
          nextIsActive,
          sessionsRevoked,
          ...(reason ? { reason } : {}),
        },
      });

      return { updated, sessionsRevoked };
    });

    return res.status(200).json({
      user: result.updated.toSafeJSON(),
      sessionsRevoked: result.sessionsRevoked,
    });
  } catch (error) {
    return next(error);
  }
}

export async function listAdminAuditLogs(req, res, next) {
  try {
    const queryResult = parseAdminAuditQuery(req.query);
    if (!queryResult.valid) {
      const error = new AppError('Invalid audit log query parameters.', 400, {
        fieldErrors: queryResult.errors,
      });
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }

    const { page, limit, actorId, entityId, action, entityType, from, to } = queryResult.data;
    const filter = {};

    if (actorId) filter.actor = actorId;
    if (entityId) filter.entityId = entityId;
    if (action) filter.action = new RegExp(escapeRegex(action), 'i');
    if (entityType) filter.entityType = new RegExp(`^${escapeRegex(entityType)}$`, 'i');
    if (from || to) {
      filter.createdAt = {};
      if (from) filter.createdAt.$gte = from;
      if (to) filter.createdAt.$lte = to;
    }

    const skip = (page - 1) * limit;
    const [logs, total] = await Promise.all([
      AuditLog.find(filter)
        .populate('actor', 'name')
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      AuditLog.countDocuments(filter),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));

    return res.status(200).json({
      auditLogs: logs.map((entry) => ({
        id: entry._id.toString(),
        actorId: entry.actor?._id?.toString() || entry.actor?.toString() || '',
        actorName: entry.actor?.name || 'System user',
        actorRole: entry.actorRole,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId?.toString() || '',
        metadata: entry.metadata || {},
        createdAt: entry.createdAt,
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    });
  } catch (error) {
    return next(error);
  }
}
