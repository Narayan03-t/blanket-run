import { DONATION_CATEGORIES } from '../models/Donation.js';
import { SHELTER_VERIFICATION_STATUSES } from '../models/Shelter.js';
import { REQUEST_STATUSES, REQUEST_URGENCIES } from '../models/ShelterRequest.js';
import { isValidEmail, normalizeEmail } from './authValidators.js';

const PHONE_REGEX = /^[0-9+\-()\s]{7,25}$/;

export const ALLOWED_SHELTER_VERIFICATION_TRANSITIONS = {
  pending: ['verified', 'rejected', 'suspended'],
  verified: ['suspended', 'rejected'],
  rejected: ['verified', 'pending'],
  suspended: ['verified', 'rejected'],
};

export const ALLOWED_REQUEST_TRANSITIONS = {
  pending_approval: ['open', 'rejected', 'cancelled'],
  open: ['partially_fulfilled', 'fulfilled', 'cancelled'],
  partially_fulfilled: ['open', 'fulfilled', 'cancelled'],
  fulfilled: [],
  rejected: [],
  cancelled: [],
};

export function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseStrictPositiveInt(rawValue) {
  if (typeof rawValue === 'number') {
    return Number.isInteger(rawValue) ? rawValue : NaN;
  }
  if (typeof rawValue === 'string' && /^\d+$/.test(rawValue.trim())) {
    return Number.parseInt(rawValue.trim(), 10);
  }
  return NaN;
}

function parseOptionalGeoLocation(source, errors) {
  if (source.location === undefined) {
    return { provided: false, location: undefined, locationMeta: undefined };
  }
  if (source.location === null) {
    return { provided: true, location: null, locationMeta: null };
  }

  if (
    typeof source.location !== 'object' ||
    Array.isArray(source.location) ||
    source.location.type !== 'Point' ||
    !Array.isArray(source.location.coordinates) ||
    source.location.coordinates.length !== 2
  ) {
    errors.location = 'Location must be a GeoJSON Point with [longitude, latitude] coordinates.';
    return { provided: true, location: undefined, locationMeta: undefined };
  }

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
    errors.location =
      'Location coordinates must be valid longitude (-180..180) and latitude (-90..90).';
    return { provided: true, location: undefined, locationMeta: undefined };
  }

  if (lng === 0 && lat === 0) {
    errors.location = 'Coordinates [0, 0] are not accepted. Provide real verified coordinates.';
    return { provided: true, location: undefined, locationMeta: undefined };
  }

  const rawMeta =
    source.locationMeta &&
    typeof source.locationMeta === 'object' &&
    !Array.isArray(source.locationMeta)
      ? source.locationMeta
      : {};
  const geocodedAt = rawMeta.geocodedAt ? new Date(rawMeta.geocodedAt) : undefined;

  return {
    provided: true,
    location: { type: 'Point', coordinates: [lng, lat] },
    locationMeta: {
      formattedAddress:
        typeof rawMeta.formattedAddress === 'string'
          ? rawMeta.formattedAddress.trim().slice(0, 300)
          : '',
      provider: typeof rawMeta.provider === 'string' ? rawMeta.provider.trim().slice(0, 80) : '',
      precision:
        typeof rawMeta.precision === 'string' ? rawMeta.precision.trim().slice(0, 40) : '',
      verifiedByUser: Boolean(rawMeta.verifiedByUser),
      ...(geocodedAt && !Number.isNaN(geocodedAt.getTime()) ? { geocodedAt } : {}),
    },
  };
}

export function validateCreateShelterInput(body) {
  const errors = {};
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};

  const name = typeof source.name === 'string' ? source.name.trim() : '';
  const registrationCode =
    typeof source.registrationCode === 'string' ? source.registrationCode.trim() : '';
  const contactEmail = source.contactEmail ? normalizeEmail(source.contactEmail) : '';
  const contactPhone = typeof source.contactPhone === 'string' ? source.contactPhone.trim() : '';
  const address = typeof source.address === 'string' ? source.address.trim() : '';
  const operatingHours =
    typeof source.operatingHours === 'string' ? source.operatingHours.trim() : '';
  const dropOffInstructions =
    typeof source.dropOffInstructions === 'string' ? source.dropOffInstructions.trim() : '';
  const notesCapacity =
    source.capacity === undefined || source.capacity === null || source.capacity === ''
      ? undefined
      : parseStrictPositiveInt(source.capacity);

  if (name.length < 2) {
    errors.name = 'Shelter name must be at least 2 characters long.';
  } else if (name.length > 140) {
    errors.name = 'Shelter name must be 140 characters or fewer.';
  }

  if (registrationCode.length > 60) {
    errors.registrationCode = 'Registration code must be 60 characters or fewer.';
  }

  if (contactEmail && !isValidEmail(contactEmail)) {
    errors.contactEmail = 'Enter a valid contact email address.';
  }

  if (contactPhone && !PHONE_REGEX.test(contactPhone)) {
    errors.contactPhone = 'Enter a valid contact phone number.';
  }

  if (address.length < 5) {
    errors.address = 'Physical address must be at least 5 characters long.';
  } else if (address.length > 240) {
    errors.address = 'Physical address must be 240 characters or fewer.';
  }

  if (operatingHours.length > 200) {
    errors.operatingHours = 'Operating hours must be 200 characters or fewer.';
  }

  if (dropOffInstructions.length > 500) {
    errors.dropOffInstructions = 'Drop-off instructions must be 500 characters or fewer.';
  }

  if (notesCapacity !== undefined && (Number.isNaN(notesCapacity) || notesCapacity < 1 || notesCapacity > 10000)) {
    errors.capacity = 'Capacity must be a whole number between 1 and 10,000.';
  }

  const geo = parseOptionalGeoLocation(source, errors);

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: {
      name,
      registrationCode,
      contactEmail,
      contactPhone,
      address,
      operatingHours,
      dropOffInstructions,
      ...(notesCapacity !== undefined ? { capacity: notesCapacity } : {}),
      ...(geo.provided && geo.location ? { location: geo.location, locationMeta: geo.locationMeta } : {}),
    },
  };
}

export function validateUpdateShelterInput(body) {
  const errors = {};
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const updates = {};
  let unsetFields = [];

  if (source.name !== undefined) {
    const name = typeof source.name === 'string' ? source.name.trim() : '';
    if (name.length < 2) errors.name = 'Shelter name must be at least 2 characters long.';
    else if (name.length > 140) errors.name = 'Shelter name must be 140 characters or fewer.';
    else updates.name = name;
  }

  if (source.registrationCode !== undefined) {
    const code = typeof source.registrationCode === 'string' ? source.registrationCode.trim() : '';
    if (code.length > 60) errors.registrationCode = 'Registration code must be 60 characters or fewer.';
    else updates.registrationCode = code;
  }

  if (source.contactEmail !== undefined) {
    const email = source.contactEmail ? normalizeEmail(source.contactEmail) : '';
    if (email && !isValidEmail(email)) errors.contactEmail = 'Enter a valid contact email address.';
    else updates.contactEmail = email;
  }

  if (source.contactPhone !== undefined) {
    const phone = typeof source.contactPhone === 'string' ? source.contactPhone.trim() : '';
    if (phone && !PHONE_REGEX.test(phone)) errors.contactPhone = 'Enter a valid contact phone number.';
    else updates.contactPhone = phone;
  }

  if (source.address !== undefined) {
    const address = typeof source.address === 'string' ? source.address.trim() : '';
    if (address.length < 5) errors.address = 'Physical address must be at least 5 characters long.';
    else if (address.length > 240) errors.address = 'Physical address must be 240 characters or fewer.';
    else updates.address = address;
  }

  if (source.operatingHours !== undefined) {
    const hours = typeof source.operatingHours === 'string' ? source.operatingHours.trim() : '';
    if (hours.length > 200) errors.operatingHours = 'Operating hours must be 200 characters or fewer.';
    else updates.operatingHours = hours;
  }

  if (source.dropOffInstructions !== undefined) {
    const instr =
      typeof source.dropOffInstructions === 'string' ? source.dropOffInstructions.trim() : '';
    if (instr.length > 500) {
      errors.dropOffInstructions = 'Drop-off instructions must be 500 characters or fewer.';
    } else {
      updates.dropOffInstructions = instr;
    }
  }

  if (source.capacity !== undefined) {
    if (source.capacity === null || source.capacity === '') {
      unsetFields.push('capacity');
    } else {
      const cap = parseStrictPositiveInt(source.capacity);
      if (Number.isNaN(cap) || cap < 1 || cap > 10000) {
        errors.capacity = 'Capacity must be a whole number between 1 and 10,000.';
      } else {
        updates.capacity = cap;
      }
    }
  }

  const geo = parseOptionalGeoLocation(source, errors);
  if (geo.provided) {
    if (geo.location === null) {
      unsetFields.push('location', 'locationMeta');
    } else if (geo.location) {
      updates.location = geo.location;
      updates.locationMeta = geo.locationMeta;
    }
  }

  if (Object.keys(updates).length === 0 && unsetFields.length === 0 && Object.keys(errors).length === 0) {
    errors._form = 'Provide at least one valid field to update.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    updates,
    unsetFields,
  };
}

export function validateShelterVerificationInput(body) {
  const errors = {};
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};

  const verificationStatus =
    typeof source.verificationStatus === 'string'
      ? source.verificationStatus.trim().toLowerCase()
      : '';
  const verificationNotes =
    typeof source.verificationNotes === 'string' ? source.verificationNotes.trim() : '';

  if (!SHELTER_VERIFICATION_STATUSES.includes(verificationStatus)) {
    errors.verificationStatus = `Status must be one of: ${SHELTER_VERIFICATION_STATUSES.join(', ')}.`;
  }

  if (verificationNotes.length > 400) {
    errors.verificationNotes = 'Verification notes must be 400 characters or fewer.';
  } else if (verificationStatus === 'rejected' && verificationNotes.length < 3) {
    errors.verificationNotes = 'A rejection reason (at least 3 characters) is required.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: { verificationStatus, verificationNotes },
  };
}

export function validateCreateShelterRequestInput(body) {
  const errors = {};
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};

  const category = typeof source.category === 'string' ? source.category.trim().toLowerCase() : '';
  const quantityRequested = parseStrictPositiveInt(source.quantityRequested);
  const urgency =
    typeof source.urgency === 'string' && source.urgency.trim() !== ''
      ? source.urgency.trim().toLowerCase()
      : 'normal';
  const notes = typeof source.notes === 'string' ? source.notes.trim() : '';
  const shelterId = typeof source.shelterId === 'string' ? source.shelterId.trim() : '';

  let neededBy = undefined;
  if (source.neededBy !== undefined && source.neededBy !== null && source.neededBy !== '') {
    const parsed = new Date(source.neededBy);
    if (Number.isNaN(parsed.getTime())) {
      errors.neededBy = 'Enter a valid needed-by date.';
    } else {
      neededBy = parsed;
    }
  }

  if (!DONATION_CATEGORIES.includes(category)) {
    errors.category = `Category must be one of: ${DONATION_CATEGORIES.join(', ')}.`;
  }

  if (Number.isNaN(quantityRequested) || quantityRequested < 1) {
    errors.quantityRequested = 'Requested quantity must be a positive whole number.';
  } else if (quantityRequested > 5000) {
    errors.quantityRequested = 'Requested quantity cannot exceed 5,000 items per request.';
  }

  if (!REQUEST_URGENCIES.includes(urgency)) {
    errors.urgency = `Urgency must be one of: ${REQUEST_URGENCIES.join(', ')}.`;
  }

  if (notes.length > 500) {
    errors.notes = 'Notes must be 500 characters or fewer.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: {
      shelterId,
      category,
      quantityRequested,
      urgency,
      ...(neededBy ? { neededBy } : {}),
      notes,
    },
  };
}

export function validateUpdateShelterRequestInput(body) {
  const errors = {};
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const updates = {};
  const unsetFields = [];

  if (source.category !== undefined) {
    const category = typeof source.category === 'string' ? source.category.trim().toLowerCase() : '';
    if (!DONATION_CATEGORIES.includes(category)) {
      errors.category = `Category must be one of: ${DONATION_CATEGORIES.join(', ')}.`;
    } else {
      updates.category = category;
    }
  }

  if (source.quantityRequested !== undefined) {
    const qty = parseStrictPositiveInt(source.quantityRequested);
    if (Number.isNaN(qty) || qty < 1 || qty > 5000) {
      errors.quantityRequested = 'Requested quantity must be a whole number between 1 and 5,000.';
    } else {
      updates.quantityRequested = qty;
    }
  }

  if (source.urgency !== undefined) {
    const urgency = typeof source.urgency === 'string' ? source.urgency.trim().toLowerCase() : '';
    if (!REQUEST_URGENCIES.includes(urgency)) {
      errors.urgency = `Urgency must be one of: ${REQUEST_URGENCIES.join(', ')}.`;
    } else {
      updates.urgency = urgency;
    }
  }

  if (source.neededBy !== undefined) {
    if (source.neededBy === null || source.neededBy === '') {
      unsetFields.push('neededBy');
    } else {
      const parsed = new Date(source.neededBy);
      if (Number.isNaN(parsed.getTime())) {
        errors.neededBy = 'Enter a valid needed-by date.';
      } else {
        updates.neededBy = parsed;
      }
    }
  }

  if (source.notes !== undefined) {
    const notes = typeof source.notes === 'string' ? source.notes.trim() : '';
    if (notes.length > 500) {
      errors.notes = 'Notes must be 500 characters or fewer.';
    } else {
      updates.notes = notes;
    }
  }

  if (Object.keys(updates).length === 0 && unsetFields.length === 0 && Object.keys(errors).length === 0) {
    errors._form = 'Provide at least one valid field to update.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    updates,
    unsetFields,
  };
}

export function validateShelterRequestReviewInput(body) {
  const errors = {};
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};

  const decision = typeof source.decision === 'string' ? source.decision.trim().toLowerCase() : '';
  const note = typeof source.note === 'string' ? source.note.trim() : '';

  if (!['approve', 'reject'].includes(decision)) {
    errors.decision = 'Decision must be either "approve" or "reject".';
  }

  if (note.length > 300) {
    errors.note = 'Review note must be 300 characters or fewer.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: {
      decision,
      nextStatus: decision === 'approve' ? 'open' : 'rejected',
      note,
    },
  };
}

export function parseShelterListQuery(query) {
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

  const verificationStatus =
    typeof source.verificationStatus === 'string' && source.verificationStatus.trim() !== ''
      ? source.verificationStatus.trim().toLowerCase()
      : '';
  if (verificationStatus && !SHELTER_VERIFICATION_STATUSES.includes(verificationStatus)) {
    errors.verificationStatus = `Verification status filter must be one of: ${SHELTER_VERIFICATION_STATUSES.join(', ')}.`;
  }

  const search = typeof source.search === 'string' ? source.search.trim().slice(0, 100) : '';

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: { page, limit, verificationStatus, search },
  };
}

export function parseShelterRequestListQuery(query) {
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
  if (status && !REQUEST_STATUSES.includes(status)) {
    errors.status = `Status filter must be one of: ${REQUEST_STATUSES.join(', ')}.`;
  }

  const urgency =
    typeof source.urgency === 'string' && source.urgency.trim() !== ''
      ? source.urgency.trim().toLowerCase()
      : '';
  if (urgency && !REQUEST_URGENCIES.includes(urgency)) {
    errors.urgency = `Urgency filter must be one of: ${REQUEST_URGENCIES.join(', ')}.`;
  }

  const search = typeof source.search === 'string' ? source.search.trim().slice(0, 100) : '';
  const shelterId = typeof source.shelterId === 'string' ? source.shelterId.trim() : '';

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: { page, limit, category, status, urgency, search, shelterId },
  };
}
