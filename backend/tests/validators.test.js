import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  generateOpaqueToken,
  hashSessionToken,
  safeEqualStrings,
} from '../src/config/security.js';
import { Donation } from '../src/models/Donation.js';
import { validateLoginInput, validateRegisterInput } from '../src/validators/authValidators.js';
import {
  canTransitionDonationStatus,
  escapeRegex,
  parseDonationListQuery,
  validateCreateDonationInput,
  validateStatusUpdateInput,
} from '../src/validators/donationValidators.js';

describe('Auth validators', () => {
  it('normalizes email and always locks public registration role to donor', () => {
    const result = validateRegisterInput({
      name: '  Asha Sharma  ',
      email: '  ASHA@Example.ORG ',
      password: 'WinterPassword123',
      role: 'admin',
    });

    assert.equal(result.valid, true);
    assert.equal(result.data.name, 'Asha Sharma');
    assert.equal(result.data.email, 'asha@example.org');
    assert.equal(result.data.role, 'donor');

    const mgr = validateRegisterInput({
      name: 'Shelter Coordinator',
      email: 'coord@shelter.org',
      password: 'WinterPassword123',
      role: 'SHELTER_MANAGER',
    });
    assert.equal(mgr.valid, true);
    assert.equal(mgr.data.role, 'shelter_manager');

    const volAttempt = validateRegisterInput({
      name: 'Vol Attempt',
      email: 'vol@example.org',
      password: 'WinterPassword123',
      role: 'volunteer',
    });
    assert.equal(volAttempt.valid, true);
    assert.equal(volAttempt.data.role, 'donor');
  });

  it('rejects weak passwords, short names, and malformed emails', () => {
    const result = validateRegisterInput({
      name: 'A',
      email: 'not-an-email',
      password: 'short',
    });

    assert.equal(result.valid, false);
    assert.ok(result.errors.name);
    assert.ok(result.errors.email);
    assert.ok(result.errors.password);
  });

  it('validates login input cleanly', () => {
    const bad = validateLoginInput({ email: 'bad', password: '' });
    assert.equal(bad.valid, false);
    assert.ok(bad.errors.email);
    assert.ok(bad.errors.password);

    const good = validateLoginInput({ email: ' User@Example.com ', password: 'pw' });
    assert.equal(good.valid, true);
    assert.equal(good.data.email, 'user@example.com');
  });
});

describe('Donation validators & status rules', () => {
  it('accepts valid pickup donation and normalizes fields', () => {
    const result = validateCreateDonationInput({
      donorName: '  Community Drive  ',
      contactEmail: ' DONOR@Example.ORG ',
      contactPhone: '+91 98765 43210',
      category: 'BLANKETS',
      quantity: '12',
      condition: 'GENTLY_USED',
      fulfillmentPreference: 'PICKUP',
      pickupAddress: '42 Maple Street, Sector 5',
      notes: '  Clean and folded.  ',
    });

    assert.equal(result.valid, true);
    assert.equal(result.data.category, 'blankets');
    assert.equal(result.data.quantity, 12);
    assert.equal(result.data.condition, 'gently_used');
    assert.equal(result.data.fulfillmentPreference, 'pickup');
    assert.equal(result.data.contactEmail, 'donor@example.org');
    assert.equal(result.data.pickupAddress, '42 Maple Street, Sector 5');
  });

  it('clears pickupAddress when preference is dropoff', () => {
    const result = validateCreateDonationInput({
      donorName: 'Local Donor',
      category: 'jackets',
      quantity: 4,
      condition: 'new',
      fulfillmentPreference: 'dropoff',
      pickupAddress: 'Should be cleared',
    });

    assert.equal(result.valid, true);
    assert.equal(result.data.pickupAddress, '');
  });

  it('rejects invalid category, bad quantity, missing pickup address, and invalid contact info', () => {
    const result = validateCreateDonationInput(
      {
        donorName: 'X',
        contactEmail: 'invalid-email',
        contactPhone: 'abc',
        category: 'heaters',
        quantity: 0,
        condition: 'broken',
        fulfillmentPreference: 'pickup',
        pickupAddress: '12',
      },
      100
    );

    assert.equal(result.valid, false);
    assert.ok(result.errors.donorName);
    assert.ok(result.errors.contactEmail);
    assert.ok(result.errors.contactPhone);
    assert.ok(result.errors.category);
    assert.ok(result.errors.quantity);
    assert.ok(result.errors.condition);
    assert.ok(result.errors.pickupAddress);

    const floatQty = validateCreateDonationInput({
      donorName: 'Valid Name',
      category: 'blankets',
      quantity: 2.5,
      condition: 'good',
      fulfillmentPreference: 'dropoff',
    });
    assert.equal(floatQty.valid, false);
    assert.ok(floatQty.errors.quantity);

    const excessiveQty = validateCreateDonationInput(
      {
        donorName: 'Valid Name',
        category: 'blankets',
        quantity: 101,
        condition: 'good',
        fulfillmentPreference: 'dropoff',
      },
      100
    );
    assert.equal(excessiveQty.valid, false);
    assert.ok(excessiveQty.errors.quantity);
  });

  it('enforces status transition lifecycle and role ownership', () => {
    assert.equal(validateStatusUpdateInput({ status: 'bogus' }).valid, false);

    assert.equal(
      canTransitionDonationStatus({
        currentStatus: 'available',
        nextStatus: 'cancelled',
        userRole: 'donor',
        isOwner: true,
      }).allowed,
      true
    );

    const donorReserve = canTransitionDonationStatus({
      currentStatus: 'available',
      nextStatus: 'reserved',
      userRole: 'donor',
      isOwner: true,
    });
    assert.equal(donorReserve.allowed, false);
    assert.equal(donorReserve.statusCode, 403);

    const donorOther = canTransitionDonationStatus({
      currentStatus: 'available',
      nextStatus: 'cancelled',
      userRole: 'donor',
      isOwner: false,
    });
    assert.equal(donorOther.allowed, false);
    assert.equal(donorOther.statusCode, 403);

    const volunteerUpdate = canTransitionDonationStatus({
      currentStatus: 'available',
      nextStatus: 'reserved',
      userRole: 'volunteer',
      isOwner: false,
    });
    assert.equal(volunteerUpdate.allowed, false);
    assert.equal(volunteerUpdate.statusCode, 403);

    const adminSkip = canTransitionDonationStatus({
      currentStatus: 'available',
      nextStatus: 'delivered',
      userRole: 'admin',
      isOwner: false,
    });
    assert.equal(adminSkip.allowed, false);
    assert.equal(adminSkip.statusCode, 400);

    const terminalChange = canTransitionDonationStatus({
      currentStatus: 'delivered',
      nextStatus: 'cancelled',
      userRole: 'admin',
      isOwner: false,
    });
    assert.equal(terminalChange.allowed, false);
    assert.equal(terminalChange.statusCode, 400);

    assert.equal(
      canTransitionDonationStatus({
        currentStatus: 'available',
        nextStatus: 'reserved',
        userRole: 'admin',
        isOwner: false,
      }).allowed,
      true
    );
  });

  it('validates list query params and escapes regex search input', () => {
    const valid = parseDonationListQuery({
      page: '2',
      limit: '20',
      category: 'jackets',
      status: 'available',
      search: 'warm (coat)+',
    });
    assert.equal(valid.valid, true);
    assert.equal(valid.data.page, 2);
    assert.equal(valid.data.limit, 20);
    assert.equal(escapeRegex('a+b(c)?'), 'a\\+b\\(c\\)\\?');

    const invalid = parseDonationListQuery({
      page: '0',
      limit: '999',
      category: 'unknown',
      status: 'unknown',
    });
    assert.equal(invalid.valid, false);
    assert.ok(invalid.errors.page);
    assert.ok(invalid.errors.limit);
    assert.ok(invalid.errors.category);
    assert.ok(invalid.errors.status);
  });

  it('validates optional verified location and pickupWindow fields safely', () => {
    const start = '2026-12-20T10:00:00.000Z';
    const end = '2026-12-20T14:00:00.000Z';

    const valid = validateCreateDonationInput({
      donorName: 'Verified Donor',
      category: 'blankets',
      quantity: 3,
      condition: 'new',
      fulfillmentPreference: 'pickup',
      pickupAddress: '10 Verified Ave',
      location: { type: 'Point', coordinates: [77.209, 28.6139] },
      locationMeta: {
        formattedAddress: '10 Verified Ave, New Delhi',
        provider: 'manual',
        precision: 'rooftop',
        verifiedByUser: true,
      },
      pickupWindow: { start, end },
    });

    assert.equal(valid.valid, true);
    assert.deepEqual(valid.data.location, { type: 'Point', coordinates: [77.209, 28.6139] });
    assert.equal(valid.data.locationMeta.verifiedByUser, true);
    assert.ok(valid.data.pickupWindow.end > valid.data.pickupWindow.start);

    const invalid = validateCreateDonationInput({
      donorName: 'Invalid Geo Donor',
      category: 'jackets',
      quantity: 2,
      condition: 'good',
      fulfillmentPreference: 'pickup',
      pickupAddress: '12 Invalid Way',
      location: { type: 'Point', coordinates: [220, -95] },
      pickupWindow: { start: end, end: start },
    });

    assert.equal(invalid.valid, false);
    assert.ok(invalid.errors.location);
    assert.ok(invalid.errors.pickupWindow);

    const dropoff = validateCreateDonationInput({
      donorName: 'Dropoff Donor',
      category: 'jackets',
      quantity: 2,
      condition: 'good',
      fulfillmentPreference: 'dropoff',
      location: { type: 'Point', coordinates: [77.209, 28.6139] },
      pickupWindow: { start, end },
    });

    assert.equal(dropoff.valid, true);
    assert.equal(dropoff.data.location, undefined);
    assert.equal(dropoff.data.pickupWindow, undefined);
  });

  it('serializes legacy donations without new fields and redacts coordinates', () => {
    const legacy = new Donation({
      donor: '507f1f77bcf86cd799439011',
      donorName: 'Legacy Donor',
      contactEmail: 'legacy@example.test',
      contactPhone: '+91 90000 00000',
      category: 'blankets',
      quantity: 8,
      condition: 'good',
      fulfillmentPreference: 'pickup',
      pickupAddress: '50 Old Street',
      status: 'available',
    });

    legacy.set('allocatedQuantity', undefined);
    legacy.set('fulfilledQuantity', undefined);

    const priv = legacy.toPrivateJSON();
    assert.equal(priv.allocatedQuantity, 0);
    assert.equal(priv.fulfilledQuantity, 0);
    assert.equal(priv.remainingQuantity, 8);
    assert.equal(priv.location, null);
    assert.equal(priv.pickupWindow, null);
    assert.equal(priv.hasVerifiedLocation, false);

    legacy.location = { type: 'Point', coordinates: [77.209, 28.6139] };
    const redacted = legacy.toRedactedJSON();
    assert.equal(redacted.privacyRedacted, true);
    assert.equal(redacted.hasVerifiedLocation, true);
    assert.equal(redacted.location, undefined);
    assert.equal(redacted.locationMeta, undefined);
    assert.equal(redacted.pickupAddress, undefined);
    assert.equal(redacted.contactEmail, undefined);
    assert.equal(redacted.contactPhone, undefined);
    assert.equal(redacted.remainingQuantity, 8);
  });
});

describe('Security helpers', () => {
  it('hashes tokens deterministically and compares strings safely', () => {
    const raw = generateOpaqueToken(32);
    assert.equal(raw.length, 64);
    const hashA = hashSessionToken(raw);
    const hashB = hashSessionToken(raw);
    assert.equal(hashA, hashB);
    assert.notEqual(hashA, raw);
    assert.equal(safeEqualStrings('abc123', 'abc123'), true);
    assert.equal(safeEqualStrings('abc123', 'abc124'), false);
    assert.equal(safeEqualStrings('abc', 'abcd'), false);
  });
});
