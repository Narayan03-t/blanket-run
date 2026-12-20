import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Shelter } from '../src/models/Shelter.js';
import {
  parseShelterListQuery,
  parseShelterRequestListQuery,
  validateCreateShelterInput,
  validateCreateShelterRequestInput,
  validateShelterRequestReviewInput,
  validateShelterVerificationInput,
  validateUpdateShelterInput,
  validateUpdateShelterRequestInput,
} from '../src/validators/shelterValidators.js';

describe('Shelter validators & serializers', () => {
  it('validates shelter creation with optional verified coordinates', () => {
    const res = validateCreateShelterInput({
      name: '  Winter Haven Shelter  ',
      contactEmail: ' INFO@Haven.ORG ',
      contactPhone: '+91 98111 22233',
      address: '24 Relief Road',
      capacity: '120',
      location: { type: 'Point', coordinates: [77.21, 28.61] },
      locationMeta: { provider: 'manual', verifiedByUser: true },
    });

    assert.equal(res.valid, true);
    assert.equal(res.data.name, 'Winter Haven Shelter');
    assert.equal(res.data.contactEmail, 'info@haven.org');
    assert.equal(res.data.capacity, 120);
    assert.deepEqual(res.data.location, { type: 'Point', coordinates: [77.21, 28.61] });
  });

  it('rejects invalid shelter inputs and out-of-range coordinates', () => {
    const res = validateCreateShelterInput({
      name: 'A',
      contactEmail: 'not-email',
      contactPhone: 'abc',
      address: '12',
      capacity: 0,
      location: { type: 'Point', coordinates: [300, 99] },
    });

    assert.equal(res.valid, false);
    assert.ok(res.errors.name);
    assert.ok(res.errors.contactEmail);
    assert.ok(res.errors.contactPhone);
    assert.ok(res.errors.address);
    assert.ok(res.errors.capacity);
    assert.ok(res.errors.location);
  });

  it('redacts private fields and coordinates in toPublicJSON()', () => {
    const shelter = new Shelter({
      manager: '507f1f77bcf86cd799439011',
      name: 'Privacy Shelter',
      contactEmail: 'secret@shelter.test',
      contactPhone: '+91 99999 88888',
      address: '99 Private Alley',
      dropOffInstructions: 'Use back gate code',
      verificationNotes: 'Internal review note',
      location: { type: 'Point', coordinates: [77.21, 28.61] },
      verificationStatus: 'verified',
      isActive: true,
    });

    const pub = shelter.toPublicJSON();
    assert.equal(pub.privacyRedacted, true);
    assert.equal(pub.hasVerifiedLocation, true);
    assert.equal(pub.contactEmail, undefined);
    assert.equal(pub.contactPhone, undefined);
    assert.equal(pub.address, undefined);
    assert.equal(pub.dropOffInstructions, undefined);
    assert.equal(pub.verificationNotes, undefined);
    assert.equal(pub.location, undefined);
    assert.equal(pub.locationMeta, undefined);
  });

  it('validates shelter update, verification, and list query params', () => {
    assert.equal(validateUpdateShelterInput({}).valid, false);
    assert.equal(validateUpdateShelterInput({ operatingHours: '09:00–18:00' }).valid, true);
    assert.equal(validateShelterVerificationInput({ verificationStatus: 'unknown' }).valid, false);
    assert.equal(validateShelterVerificationInput({ verificationStatus: 'verified' }).valid, true);
    assert.equal(parseShelterListQuery({ page: '0', limit: '99' }).valid, false);
    assert.equal(parseShelterListQuery({ verificationStatus: 'verified' }).valid, true);
  });
});

describe('ShelterRequest validators', () => {
  it('validates request create, update, review, and query params', () => {
    const valid = validateCreateShelterRequestInput({
      category: 'BLANKETS',
      quantityRequested: '25',
      urgency: 'CRITICAL',
      neededBy: '2026-12-28',
      notes: 'Cold snap forecast',
    });
    assert.equal(valid.valid, true);
    assert.equal(valid.data.category, 'blankets');
    assert.equal(valid.data.quantityRequested, 25);
    assert.equal(valid.data.urgency, 'critical');

    const bad = validateCreateShelterRequestInput({
      category: 'tents',
      quantityRequested: -3,
      urgency: 'urgent',
      neededBy: 'not-a-date',
    });
    assert.equal(bad.valid, false);
    assert.ok(bad.errors.category);
    assert.ok(bad.errors.quantityRequested);
    assert.ok(bad.errors.urgency);
    assert.ok(bad.errors.neededBy);

    assert.equal(validateUpdateShelterRequestInput({}).valid, false);
    assert.equal(validateShelterRequestReviewInput({ decision: 'approve' }).data.nextStatus, 'open');
    assert.equal(validateShelterRequestReviewInput({ decision: 'reject' }).data.nextStatus, 'rejected');
    assert.equal(validateShelterRequestReviewInput({ decision: 'maybe' }).valid, false);
    assert.equal(parseShelterRequestListQuery({ urgency: 'high', status: 'open' }).valid, true);
    assert.equal(parseShelterRequestListQuery({ urgency: 'bad', category: 'bad' }).valid, false);
  });
});
