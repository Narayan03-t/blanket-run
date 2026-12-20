import { env } from '../config/env.js';
import {
  DONATION_CATEGORIES,
  DONATION_CONDITIONS,
  DONATION_STATUSES,
  FULFILLMENT_PREFERENCES,
} from '../models/Donation.js';
import { isValidEmail, normalizeEmail } from './authValidators.js';

const PHONE_REGEX = /^[0-9+\-()\s]{7,25}$/;

export const ALLOWED_STATUS_TRANSITIONS = {
  available: ['reserved', 'cancelled'],
  reserved: ['available', 'collected', 'cancelled'],
  collected: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
};

export function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseStrictQuantity(rawValue) {
  if (typeof rawValue === 'number') {
    return Number.isInteger(rawValue) ? rawValue : NaN;
  }
  if (typeof rawValue === 'string' && /^\d+$/.test(rawValue.trim())) {
    return Number.parseInt(rawValue.trim(), 10);
  }
  return NaN;
}

export function validateCreateDonationInput(body, maxQuantity = env.maxDonationQuantity) {
  const errors = {};
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};

  const donorName = typeof source.donorName === 'string' ? source.donorName.trim() : '';
  const contactEmail = source.contactEmail ? normalizeEmail(source.contactEmail) : '';
  const contactPhone = typeof source.contactPhone === 'string' ? source.contactPhone.trim() : '';
  const category = typeof source.category === 'string' ? source.category.trim().toLowerCase() : '';
  const quantity = parseStrictQuantity(source.quantity);
  const condition =
    typeof source.condition === 'string' ? source.condition.trim().toLowerCase() : '';
  const fulfillmentPreference =
    typeof source.fulfillmentPreference === 'string'
      ? source.fulfillmentPreference.trim().toLowerCase()
      : '';
  const rawPickupAddress =
    typeof source.pickupAddress === 'string' ? source.pickupAddress.trim() : '';
  const pickupAddress = fulfillmentPreference === 'pickup' ? rawPickupAddress : '';
  const notes = typeof source.notes === 'string' ? source.notes.trim() : '';

  let location = undefined;
  let locationMeta = undefined;
  if (source.location !== undefined && source.location !== null) {
    if (
      typeof source.location !== 'object' ||
      Array.isArray(source.location) ||
      source.location.type !== 'Point' ||
      !Array.isArray(source.location.coordinates) ||
      source.location.coordinates.length !== 2
    ) {
      errors.location = 'Location must be a GeoJSON Point with [longitude, latitude] coordinates.';
    } else {
      const [lng, lat] = source.location.coordinates;
      if (
        typeof lng !== 'number' ||
        typeof lat !== 'number' ||
        !Number.isFinite(lng) ||
        !Number.isFinite(lat) ||
        lng < -180 ||
        lng > 180 ||
        lat < -90 ||
        lat > 90
      ) {
        errors.location = 'Location coordinates must be valid longitude (-180..180) and latitude (-90..90).';
      } else if (lng === 0 && lat === 0) {
        errors.location = 'Coordinates [0, 0] are not accepted. Provide real verified coordinates.';
      } else if (fulfillmentPreference === 'pickup') {
        location = { type: 'Point', coordinates: [lng, lat] };
        const rawMeta =
          source.locationMeta && typeof source.locationMeta === 'object' && !Array.isArray(source.locationMeta)
            ? source.locationMeta
            : {};
        const geocodedAt = rawMeta.geocodedAt ? new Date(rawMeta.geocodedAt) : undefined;
        locationMeta = {
          formattedAddress:
            typeof rawMeta.formattedAddress === 'string'
              ? rawMeta.formattedAddress.trim().slice(0, 300)
              : '',
          provider:
            typeof rawMeta.provider === 'string' ? rawMeta.provider.trim().slice(0, 80) : '',
          precision:
            typeof rawMeta.precision === 'string' ? rawMeta.precision.trim().slice(0, 40) : '',
          verifiedByUser: Boolean(rawMeta.verifiedByUser),
          ...(geocodedAt && !Number.isNaN(geocodedAt.getTime()) ? { geocodedAt } : {}),
        };
      }
    }
  }

  let pickupWindow = undefined;
  if (source.pickupWindow !== undefined && source.pickupWindow !== null) {
    if (typeof source.pickupWindow !== 'object' || Array.isArray(source.pickupWindow)) {
      errors.pickupWindow = 'Pickup window must include valid start and end timestamps.';
    } else {
      const startDate = new Date(source.pickupWindow.start);
      const endDate = new Date(source.pickupWindow.end);
      if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
        errors.pickupWindow = 'Pickup window start and end must be valid dates.';
      } else if (endDate <= startDate) {
        errors.pickupWindow = 'Pickup window end must be after start.';
      } else if (fulfillmentPreference === 'pickup') {
        pickupWindow = { start: startDate, end: endDate };
      }
    }
  }

  if (donorName.length < 2) {
    errors.donorName = 'Donor name must be at least 2 characters long.';
  } else if (donorName.length > 120) {
    errors.donorName = 'Donor name must be 120 characters or fewer.';
  }

  if (contactEmail && !isValidEmail(contactEmail)) {
    errors.contactEmail = 'Enter a valid contact email address.';
  }

  if (contactPhone && !PHONE_REGEX.test(contactPhone)) {
    errors.contactPhone = 'Enter a valid contact phone number (7–25 digits or + - ( ) characters).';
  }

  if (!DONATION_CATEGORIES.includes(category)) {
    errors.category = `Category must be one of: ${DONATION_CATEGORIES.join(', ')}.`;
  }

  if (Number.isNaN(quantity) || quantity < 1) {
    errors.quantity = 'Quantity must be a positive whole number.';
  } else if (quantity > maxQuantity) {
    errors.quantity = `Quantity cannot exceed ${maxQuantity} items per submission.`;
  }

  if (!DONATION_CONDITIONS.includes(condition)) {
    errors.condition = `Condition must be one of: ${DONATION_CONDITIONS.join(', ')}.`;
  }

  if (!FULFILLMENT_PREFERENCES.includes(fulfillmentPreference)) {
    errors.fulfillmentPreference = `Preference must be one of: ${FULFILLMENT_PREFERENCES.join(', ')}.`;
  }

  if (fulfillmentPreference === 'pickup') {
    if (rawPickupAddress.length < 5) {
      errors.pickupAddress = 'Pickup address is required (at least 5 characters) for pickup requests.';
    } else if (rawPickupAddress.length > 240) {
      errors.pickupAddress = 'Pickup address must be 240 characters or fewer.';
    }
  }

  if (notes.length > 500) {
    errors.notes = 'Notes must be 500 characters or fewer.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: {
      donorName,
      contactEmail,
      contactPhone,
      category,
      quantity,
      condition,
      fulfillmentPreference,
      pickupAddress,
      ...(location ? { location, locationMeta } : {}),
      ...(pickupWindow ? { pickupWindow } : {}),
      notes,
    },
  };
}

export function validateStatusUpdateInput(body) {
  const errors = {};
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};

  const status = typeof source.status === 'string' ? source.status.trim().toLowerCase() : '';
  const note = typeof source.note === 'string' ? source.note.trim() : '';

  if (!DONATION_STATUSES.includes(status)) {
    errors.status = `Status must be one of: ${DONATION_STATUSES.join(', ')}.`;
  }

  if (note.length > 300) {
    errors.note = 'Status note must be 300 characters or fewer.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: { status, note },
  };
}

export function canTransitionDonationStatus({ currentStatus, nextStatus, userRole, isOwner }) {
  if (currentStatus === nextStatus) {
    return {
      allowed: false,
      statusCode: 400,
      code: 'INVALID_STATUS_TRANSITION',
      message: `Donation is already in status "${currentStatus}".`,
    };
  }

  const allowedNext = ALLOWED_STATUS_TRANSITIONS[currentStatus] || [];
  if (!allowedNext.includes(nextStatus)) {
    return {
      allowed: false,
      statusCode: 400,
      code: 'INVALID_STATUS_TRANSITION',
      message: `Cannot transition donation from "${currentStatus}" to "${nextStatus}".`,
    };
  }

  if (userRole === 'admin') {
    return { allowed: true };
  }

  if (userRole === 'donor') {
    if (!isOwner) {
      return {
        allowed: false,
        statusCode: 403,
        code: 'FORBIDDEN',
        message: 'You can only update your own donations.',
      };
    }
    if (currentStatus === 'available' && nextStatus === 'cancelled') {
      return { allowed: true };
    }
    return {
      allowed: false,
      statusCode: 403,
      code: 'FORBIDDEN',
      message: 'Donors may only cancel their own available donations.',
    };
  }

  return {
    allowed: false,
    statusCode: 403,
    code: 'FORBIDDEN',
    message: 'Your role is not authorized to change donation status in this phase.',
  };
}

export function parseDonationListQuery(query) {
  const source = query && typeof query === 'object' ? query : {};
  const errors = {};

  const rawPage = source.page !== undefined ? String(source.page) : '1';
  const rawLimit = source.limit !== undefined ? String(source.limit) : '10';

  const page = /^\d+$/.test(rawPage) ? Number.parseInt(rawPage, 10) : NaN;
  const limit = /^\d+$/.test(rawLimit) ? Number.parseInt(rawLimit, 10) : NaN;

  if (Number.isNaN(page) || page < 1) {
    errors.page = 'Page must be a positive integer.';
  }

  if (Number.isNaN(limit) || limit < 1 || limit > 50) {
    errors.limit = 'Limit must be an integer between 1 and 50.';
  }

  const category =
    typeof source.category === 'string' && source.category.trim() !== ''
      ? source.category.trim().toLowerCase()
      : '';
  if (category && !DONATION_CATEGORIES.includes(category)) {
    errors.category = `Category filter must be one of: ${DONATION_CATEGORIES.join(', ')}.`;
  }

  const status =
    typeof source.status === 'string' && source.status.trim() !== ''
      ? source.status.trim().toLowerCase()
      : '';
  if (status && !DONATION_STATUSES.includes(status)) {
    errors.status = `Status filter must be one of: ${DONATION_STATUSES.join(', ')}.`;
  }

  const search = typeof source.search === 'string' ? source.search.trim().slice(0, 100) : '';

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: { page, limit, category, status, search },
  };
}
