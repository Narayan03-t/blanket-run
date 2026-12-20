import { PICKUP_JOB_STATUSES } from '../models/PickupJob.js';
import {
  VOLUNTEER_VEHICLE_TYPES,
  VOLUNTEER_VERIFICATION_STATUSES,
} from '../models/VolunteerProfile.js';

const PHONE_REGEX = /^[0-9+\-()\s]{7,25}$/;

export const ALLOWED_PICKUP_TRANSITIONS = {
  open: ['accepted', 'assigned', 'cancelled'],
  accepted: ['en_route_pickup', 'open', 'cancelled'],
  assigned: ['en_route_pickup', 'open', 'cancelled'],
  en_route_pickup: ['picked_up', 'open', 'cancelled'],
  picked_up: [],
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

export function validateVolunteerProfileInput(body) {
  const errors = {};
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};

  const phone = typeof source.phone === 'string' ? source.phone.trim() : '';
  const preferredContactMethod =
    typeof source.preferredContactMethod === 'string'
      ? source.preferredContactMethod.trim().toLowerCase()
      : 'email';
  const vehicleType =
    typeof source.vehicleType === 'string' ? source.vehicleType.trim().toLowerCase() : 'none';
  const maxItemCapacity =
    source.maxItemCapacity === undefined ? 20 : parseStrictPositiveInt(source.maxItemCapacity);
  const serviceArea = typeof source.serviceArea === 'string' ? source.serviceArea.trim() : '';
  const availabilityNotes =
    typeof source.availabilityNotes === 'string' ? source.availabilityNotes.trim() : '';
  const isAvailable = source.isAvailable === undefined ? true : Boolean(source.isAvailable);

  if (phone && !PHONE_REGEX.test(phone)) {
    errors.phone = 'Enter a valid phone number.';
  }
  if (!['email', 'phone'].includes(preferredContactMethod)) {
    errors.preferredContactMethod = 'Preferred contact method must be "email" or "phone".';
  }
  if (!VOLUNTEER_VEHICLE_TYPES.includes(vehicleType)) {
    errors.vehicleType = `Vehicle type must be one of: ${VOLUNTEER_VEHICLE_TYPES.join(', ')}.`;
  }
  if (Number.isNaN(maxItemCapacity) || maxItemCapacity < 1 || maxItemCapacity > 500) {
    errors.maxItemCapacity = 'Max item capacity must be a whole number between 1 and 500.';
  }
  if (serviceArea.length > 120) {
    errors.serviceArea = 'Service area must be 120 characters or fewer.';
  }
  if (availabilityNotes.length > 300) {
    errors.availabilityNotes = 'Availability notes must be 300 characters or fewer.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: {
      phone,
      preferredContactMethod,
      vehicleType,
      maxItemCapacity,
      serviceArea,
      availabilityNotes,
      isAvailable,
    },
  };
}

export function validateVolunteerVerificationInput(body) {
  const errors = {};
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};

  const verificationStatus =
    typeof source.verificationStatus === 'string'
      ? source.verificationStatus.trim().toLowerCase()
      : '';
  const verificationNotes =
    typeof source.verificationNotes === 'string' ? source.verificationNotes.trim() : '';

  if (!VOLUNTEER_VERIFICATION_STATUSES.includes(verificationStatus)) {
    errors.verificationStatus = `Status must be one of: ${VOLUNTEER_VERIFICATION_STATUSES.join(', ')}.`;
  }
  if (verificationNotes.length > 400) {
    errors.verificationNotes = 'Verification notes must be 400 characters or fewer.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: { verificationStatus, verificationNotes },
  };
}

export function validateCreatePickupJobInput(body) {
  const errors = {};
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};

  const allocationId = typeof source.allocationId === 'string' ? source.allocationId.trim() : '';
  const pickupZone =
    typeof source.pickupZone === 'string' && source.pickupZone.trim() !== ''
      ? source.pickupZone.trim()
      : 'Local pickup area';
  const note = typeof source.note === 'string' ? source.note.trim() : '';

  if (!allocationId) errors.allocationId = 'Allocation ID is required.';
  if (pickupZone.length > 120) errors.pickupZone = 'Pickup zone must be 120 characters or fewer.';
  if (note.length > 300) errors.note = 'Note must be 300 characters or fewer.';

  let scheduledWindow = undefined;
  if (source.scheduledWindow !== undefined && source.scheduledWindow !== null) {
    if (typeof source.scheduledWindow !== 'object' || Array.isArray(source.scheduledWindow)) {
      errors.scheduledWindow = 'Scheduled window must be an object with start and end.';
    } else {
      const start = new Date(source.scheduledWindow.start);
      const end = new Date(source.scheduledWindow.end);
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
        errors.scheduledWindow = 'Scheduled window end must be a valid date after start.';
      } else {
        scheduledWindow = { start, end };
      }
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: {
      allocationId,
      pickupZone,
      ...(scheduledWindow ? { scheduledWindow } : {}),
      note,
    },
  };
}

export function validatePickupStatusInput(body) {
  const errors = {};
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};

  const status = typeof source.status === 'string' ? source.status.trim().toLowerCase() : '';
  const note = typeof source.note === 'string' ? source.note.trim() : '';

  if (!PICKUP_JOB_STATUSES.includes(status)) {
    errors.status = `Status must be one of: ${PICKUP_JOB_STATUSES.join(', ')}.`;
  }
  if (note.length > 300) errors.note = 'Note must be 300 characters or fewer.';

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: { status, note },
  };
}

export function parsePickupListQuery(query) {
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
  if (status && !PICKUP_JOB_STATUSES.includes(status)) {
    errors.status = `Status filter must be one of: ${PICKUP_JOB_STATUSES.join(', ')}.`;
  }

  const mine = source.mine === 'true' || source.mine === '1';

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: { page, limit, status, mine },
  };
}
