import { ALLOCATION_FULFILLMENT_MODES, ALLOCATION_STATUSES } from '../models/Allocation.js';

function parseStrictPositiveInt(rawValue) {
  if (typeof rawValue === 'number') {
    return Number.isInteger(rawValue) ? rawValue : NaN;
  }
  if (typeof rawValue === 'string' && /^\d+$/.test(rawValue.trim())) {
    return Number.parseInt(rawValue.trim(), 10);
  }
  return NaN;
}

export function validateCreateAllocationInput(body) {
  const errors = {};
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};

  const donationId = typeof source.donationId === 'string' ? source.donationId.trim() : '';
  const shelterRequestId =
    typeof source.shelterRequestId === 'string' ? source.shelterRequestId.trim() : '';
  const quantity = parseStrictPositiveInt(source.quantity);
  const fulfillmentMode =
    typeof source.fulfillmentMode === 'string'
      ? source.fulfillmentMode.trim().toLowerCase()
      : 'volunteer_pickup';
  const note = typeof source.note === 'string' ? source.note.trim() : '';

  if (!donationId) errors.donationId = 'Donation ID is required.';
  if (!shelterRequestId) errors.shelterRequestId = 'Shelter request ID is required.';
  if (Number.isNaN(quantity) || quantity < 1) {
    errors.quantity = 'Allocation quantity must be a positive whole number.';
  } else if (quantity > 5000) {
    errors.quantity = 'Allocation quantity cannot exceed 5,000 items.';
  }
  if (!ALLOCATION_FULFILLMENT_MODES.includes(fulfillmentMode)) {
    errors.fulfillmentMode = `Fulfillment mode must be one of: ${ALLOCATION_FULFILLMENT_MODES.join(', ')}.`;
  }
  if (note.length > 300) errors.note = 'Note must be 300 characters or fewer.';

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: { donationId, shelterRequestId, quantity, fulfillmentMode, note },
  };
}

export function parseAllocationListQuery(query) {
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
  if (status && !ALLOCATION_STATUSES.includes(status)) {
    errors.status = `Status filter must be one of: ${ALLOCATION_STATUSES.join(', ')}.`;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: { page, limit, status },
  };
}
