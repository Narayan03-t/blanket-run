import mongoose from 'mongoose';
import { USER_ROLES } from '../models/User.js';

export function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parsePagination(source, errors, defaultLimit = 10) {
  const rawPage = source.page !== undefined ? String(source.page) : '1';
  const rawLimit = source.limit !== undefined ? String(source.limit) : String(defaultLimit);
  const page = /^\d+$/.test(rawPage) ? Number.parseInt(rawPage, 10) : NaN;
  const limit = /^\d+$/.test(rawLimit) ? Number.parseInt(rawLimit, 10) : NaN;

  if (Number.isNaN(page) || page < 1) errors.page = 'Page must be a positive integer.';
  if (Number.isNaN(limit) || limit < 1 || limit > 50) {
    errors.limit = 'Limit must be an integer between 1 and 50.';
  }
  return { page, limit };
}

export function parseAdminUsersQuery(query) {
  const source = query && typeof query === 'object' ? query : {};
  const errors = {};
  const { page, limit } = parsePagination(source, errors, 10);

  const role =
    typeof source.role === 'string' && source.role.trim() !== ''
      ? source.role.trim().toLowerCase()
      : '';
  if (role && !USER_ROLES.includes(role)) {
    errors.role = `Role filter must be one of: ${USER_ROLES.join(', ')}.`;
  }

  let isActive = undefined;
  if (source.isActive !== undefined && String(source.isActive).trim() !== '') {
    const normalized = String(source.isActive).trim().toLowerCase();
    if (normalized === 'true') isActive = true;
    else if (normalized === 'false') isActive = false;
    else errors.isActive = 'isActive filter must be "true" or "false".';
  }

  const search = typeof source.search === 'string' ? source.search.trim().slice(0, 100) : '';

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: { page, limit, role, isActive, search },
  };
}

export function validateAdminRoleUpdateInput(body) {
  const errors = {};
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};

  const role = typeof source.role === 'string' ? source.role.trim().toLowerCase() : '';
  const reason = typeof source.reason === 'string' ? source.reason.trim() : '';

  if (!USER_ROLES.includes(role)) {
    errors.role = `Role must be one of: ${USER_ROLES.join(', ')}.`;
  }
  if (reason.length > 300) {
    errors.reason = 'Reason must be 300 characters or fewer.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: { role, reason },
  };
}

export function validateAdminUserStatusInput(body) {
  const errors = {};
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};

  if (typeof source.isActive !== 'boolean') {
    errors.isActive = 'isActive must be a boolean (true or false).';
  }
  const reason = typeof source.reason === 'string' ? source.reason.trim() : '';
  if (reason.length > 300) {
    errors.reason = 'Reason must be 300 characters or fewer.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: { isActive: source.isActive, reason },
  };
}

export function parseAdminAuditQuery(query) {
  const source = query && typeof query === 'object' ? query : {};
  const errors = {};
  const { page, limit } = parsePagination(source, errors, 20);

  const actorId = typeof source.actorId === 'string' ? source.actorId.trim() : '';
  if (actorId && !mongoose.isValidObjectId(actorId)) {
    errors.actorId = 'actorId must be a valid identifier.';
  }

  const entityId = typeof source.entityId === 'string' ? source.entityId.trim() : '';
  if (entityId && !mongoose.isValidObjectId(entityId)) {
    errors.entityId = 'entityId must be a valid identifier.';
  }

  const action = typeof source.action === 'string' ? source.action.trim().slice(0, 80) : '';
  const entityType =
    typeof source.entityType === 'string' ? source.entityType.trim().slice(0, 60) : '';

  let from = null;
  if (source.from !== undefined && String(source.from).trim() !== '') {
    const parsedFrom = new Date(String(source.from).trim());
    if (Number.isNaN(parsedFrom.getTime())) {
      errors.from = 'from must be a valid date.';
    } else {
      from = parsedFrom;
    }
  }

  let to = null;
  if (source.to !== undefined && String(source.to).trim() !== '') {
    const parsedTo = new Date(String(source.to).trim());
    if (Number.isNaN(parsedTo.getTime())) {
      errors.to = 'to must be a valid date.';
    } else {
      to = parsedTo;
    }
  }

  if (from && to && from > to) {
    errors.to = '"to" date must be on or after "from" date.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: { page, limit, actorId, entityId, action, entityType, from, to },
  };
}
