import { DELIVERY_EXCEPTION_REASONS, DELIVERY_STATUSES } from '../models/Delivery.js';

export const ALLOWED_DELIVERY_TRANSITIONS = {
  awaiting_pickup: ['in_transit', 'cancelled'],
  in_transit: ['arrived', 'exception', 'cancelled'],
  arrived: ['delivered', 'exception', 'cancelled'],
  exception: ['in_transit', 'delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
};

function parseStrictPositiveInt(rawValue) {
  if (typeof rawValue === 'number') {
    return Number.isInteger(rawValue) ? rawValue : NaN;
  }
  if (typeof rawValue === 'string' && /^\d+$/.test(rawValue.trim())) {
    return Number.parseInt(rawValue.trim(), 10);
  }
  return NaN;
}

export function validateCreateDeliveryInput(body) {
  const errors = {};
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};

  const allocationId = typeof source.allocationId === 'string' ? source.allocationId.trim() : '';
  const note = typeof source.note === 'string' ? source.note.trim() : '';

  if (!allocationId) errors.allocationId = 'Allocation ID is required.';
  if (note.length > 300) errors.note = 'Note must be 300 characters or fewer.';

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: { allocationId, note },
  };
}

export function validateDeliveryStatusInput(body) {
  const errors = {};
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};

  const status = typeof source.status === 'string' ? source.status.trim().toLowerCase() : '';
  const note = typeof source.note === 'string' ? source.note.trim() : '';

  if (!['in_transit', 'arrived', 'cancelled'].includes(status)) {
    errors.status = 'Status must be "in_transit", "arrived", or "cancelled". Use dedicated endpoints for confirmation or exception reporting.';
  }
  if (note.length > 300) errors.note = 'Note must be 300 characters or fewer.';

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: { status, note },
  };
}

export function validateConfirmDeliveryInput(body) {
  const errors = {};
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};

  const deliveredQuantity = parseStrictPositiveInt(source.deliveredQuantity);
  const recipientName =
    typeof source.recipientName === 'string' ? source.recipientName.trim() : '';
  const confirmationNote =
    typeof source.confirmationNote === 'string' ? source.confirmationNote.trim() : '';

  if (Number.isNaN(deliveredQuantity) || deliveredQuantity < 1) {
    errors.deliveredQuantity = 'Delivered quantity must be a positive whole number.';
  } else if (deliveredQuantity > 5000) {
    errors.deliveredQuantity = 'Delivered quantity cannot exceed 5,000 items.';
  }
  if (recipientName.length > 120) {
    errors.recipientName = 'Recipient name must be 120 characters or fewer.';
  }
  if (confirmationNote.length > 400) {
    errors.confirmationNote = 'Confirmation note must be 400 characters or fewer.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: { deliveredQuantity, recipientName, confirmationNote },
  };
}

export function validateDeliveryExceptionInput(body) {
  const errors = {};
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};

  const reason = typeof source.reason === 'string' ? source.reason.trim().toLowerCase() : '';
  const notes = typeof source.notes === 'string' ? source.notes.trim() : '';

  const validReasons = DELIVERY_EXCEPTION_REASONS.filter(Boolean);
  if (!validReasons.includes(reason)) {
    errors.reason = `Exception reason must be one of: ${validReasons.join(', ')}.`;
  }
  if (notes.length > 500) errors.notes = 'Exception notes must be 500 characters or fewer.';

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: { reason, notes },
  };
}

export function parseDeliveryListQuery(query) {
  const source = query && typeof query === 'object' ? query : {};
  const errors = {};

  const rawPage = source.page !== undefined ? String(source.page) : '1';
  const rawLimit = source.limit !== undefined ? String(source.limit) : '10';
  const page = /^\d+$/.test(rawPage) ? Number.parseInt(rawPage, 10) : NaN;
  const limit = /^\d+$/.test(rawLimit) ? Number.parseInt(rawLimit, 10) : NaN;

  if (Number.isNaN(page) || page < 1) errors.page = 'Page must be a positive integer.';
  if (Number.isNaN(limit) || limit < 1 || limit > 50) {
    errors.limit = 'Limit must be an integer between 1 and 50.';
  }

  const status =
    typeof source.status === 'string' && source.status.trim() !== ''
      ? source.status.trim().toLowerCase()
      : '';
  if (status && !DELIVERY_STATUSES.includes(status)) {
    errors.status = `Status filter must be one of: ${DELIVERY_STATUSES.join(', ')}.`;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: { page, limit, status },
  };
}
