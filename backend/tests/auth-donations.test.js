import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import mongoose from 'mongoose';
import app from '../src/app.js';
import { Donation } from '../src/models/Donation.js';
import { Session } from '../src/models/Session.js';
import { User } from '../src/models/User.js';

let server;
let baseUrl;

function extractCookieHeader(response) {
  const setCookie = response.headers.getSetCookie?.() || [];
  if (setCookie.length === 0) return '';
  return setCookie.map((entry) => entry.split(';')[0]).join('; ');
}

describe('Database-unavailable error handling (no MongoDB required)', () => {
  before(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('GET /api/health still returns 200 while database-backed routes return 503', async () => {
    const health = await fetch(`${baseUrl}/api/health`);
    assert.equal(health.status, 200);

    const authMe = await fetch(`${baseUrl}/api/auth/me`);
    assert.equal(authMe.status, 503);
    const authBody = await authMe.json();
    assert.equal(authBody.error.code, 'DATABASE_UNAVAILABLE');

    const donations = await fetch(`${baseUrl}/api/donations`);
    assert.equal(donations.status, 503);
    const donationsBody = await donations.json();
    assert.equal(donationsBody.error.code, 'DATABASE_UNAVAILABLE');
  });
});

const testMongoUri = (process.env.TEST_MONGODB_URI || '').trim();
const isSafeTestDb = /\/[a-zA-Z0-9_-]*_test(\?|$)/.test(testMongoUri);

describe(
  'Auth, RBAC, CSRF, and Donation API integration (isolated test DB)',
  {
    skip: !testMongoUri
      ? 'Set TEST_MONGODB_URI pointing to a *_test database to run live MongoDB integration tests.'
      : !isSafeTestDb
        ? 'Refusing to run integration tests against a non-*_test database URI.'
        : false,
  },
  () => {
    const createdUserIds = [];
    const createdDonationIds = [];
    let integrationServer;
    let integrationUrl;

    before(async () => {
      await mongoose.connect(testMongoUri, { serverSelectionTimeoutMS: 5000 });
      await Promise.all([User.init(), Session.init(), Donation.init()]);
      integrationServer = http.createServer(app);
      await new Promise((resolve) => integrationServer.listen(0, '127.0.0.1', resolve));
      integrationUrl = `http://127.0.0.1:${integrationServer.address().port}`;
    });

    after(async () => {
      // Strictly delete only test records created in this run — never drop DBs or collections.
      if (createdDonationIds.length > 0 || createdUserIds.length > 0) {
        const filters = [];
        if (createdDonationIds.length > 0) {
          filters.push({ _id: { $in: createdDonationIds } });
        }
        if (createdUserIds.length > 0) {
          filters.push({ donor: { $in: createdUserIds } });
        }
        await Donation.deleteMany({ $or: filters });
      }
      if (createdUserIds.length > 0) {
        await Session.deleteMany({ user: { $in: createdUserIds } });
        await User.deleteMany({ _id: { $in: createdUserIds } });
      }
      await new Promise((resolve) => integrationServer.close(resolve));
      await mongoose.disconnect();
    });

    async function registerAccount({ name, email, password, role }) {
      const response = await fetch(`${integrationUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password, role }),
      });
      const body = await response.json();
      if (body.user?.id) {
        createdUserIds.push(body.user.id);
      }
      return { response, body, cookie: extractCookieHeader(response) };
    }

    it('runs full auth, CSRF, RBAC, privacy, filters, pagination, and persistence checks', async () => {
      const suffix = Date.now();
      const donorAEmail = `donor.a.${suffix}@example.test`;
      const donorBEmail = `donor.b.${suffix}@example.test`;
      const volunteerEmail = `volunteer.${suffix}@example.test`;
      const shelterEmail = `shelter.${suffix}@example.test`;
      const adminEmail = `admin.${suffix}@example.test`;
      const testPass = 'SecureTest123';

      // 1. Unauthenticated requests rejected
      const unauthDonations = await fetch(`${integrationUrl}/api/donations`);
      assert.equal(unauthDonations.status, 401);
      const unauthMe = await fetch(`${integrationUrl}/api/auth/me`);
      assert.equal(unauthMe.status, 401);

      // 2. Public registration prevents self-assigned admin role
      const regA = await registerAccount({
        name: 'Test Donor A',
        email: donorAEmail,
        password: testPass,
        role: 'admin',
      });
      assert.equal(regA.response.status, 201);
      assert.equal(regA.body.user.role, 'donor');
      assert.equal(regA.body.user.passwordHash, undefined);
      assert.ok(regA.cookie.includes('br_session='));
      assert.ok(regA.body.csrfToken);

      // Direct DB check: stored passwordHash is bcrypt-hashed, never plaintext
      const rawUserA = await User.findById(regA.body.user.id).select('+passwordHash').lean();
      assert.ok(rawUserA);
      assert.notEqual(rawUserA.passwordHash, testPass);
      assert.ok(rawUserA.passwordHash.startsWith('$2'));

      // 3. Duplicate email rejected with 409
      const dup = await registerAccount({
        name: 'Duplicate Donor',
        email: donorAEmail.toUpperCase(),
        password: testPass,
      });
      assert.equal(dup.response.status, 409);

      // 4. Invalid credentials return generic 401
      const badLogin = await fetch(`${integrationUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: donorAEmail, password: 'WrongPassword99' }),
      });
      assert.equal(badLogin.status, 401);
      assert.equal((await badLogin.json()).error.message, 'Invalid email or password.');

      // 5. Missing AND tampered CSRF tokens rejected on state-changing requests
      const noCsrf = await fetch(`${integrationUrl}/api/donations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: regA.cookie,
        },
        body: JSON.stringify({
          donorName: 'Test Donor A',
          category: 'blankets',
          quantity: 5,
          condition: 'good',
          fulfillmentPreference: 'dropoff',
        }),
      });
      assert.equal(noCsrf.status, 403);
      assert.equal((await noCsrf.json()).error.code, 'CSRF_INVALID');

      const lastChar = regA.body.csrfToken.at(-1);
      const tamperedToken = `${regA.body.csrfToken.slice(0, -1)}${lastChar === '0' ? '1' : '0'}`;
      const tamperedCsrf = await fetch(`${integrationUrl}/api/donations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: regA.cookie,
          'X-CSRF-Token': tamperedToken,
        },
        body: JSON.stringify({
          donorName: 'Test Donor A',
          category: 'blankets',
          quantity: 5,
          condition: 'good',
          fulfillmentPreference: 'dropoff',
        }),
      });
      assert.equal(tamperedCsrf.status, 403);
      assert.equal((await tamperedCsrf.json()).error.code, 'CSRF_INVALID');

      // 6. Donor A creates donations including verified coordinates & pickup window
      const windowStart = '2026-12-21T09:00:00.000Z';
      const windowEnd = '2026-12-21T12:00:00.000Z';
      const createRes = await fetch(`${integrationUrl}/api/donations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: regA.cookie,
          'X-CSRF-Token': regA.body.csrfToken,
        },
        body: JSON.stringify({
          donorName: 'Test Donor A',
          contactEmail: donorAEmail,
          contactPhone: '+91 90000 00001',
          category: 'blankets',
          quantity: 6,
          condition: 'gently_used',
          fulfillmentPreference: 'pickup',
          pickupAddress: '101 Integration Secret Lane',
          location: { type: 'Point', coordinates: [77.209, 28.6139] },
          locationMeta: {
            formattedAddress: '101 Integration Secret Lane, Test City',
            provider: 'manual',
            precision: 'rooftop',
            verifiedByUser: true,
          },
          pickupWindow: { start: windowStart, end: windowEnd },
          notes: `WrappedBatch-${suffix}`,
        }),
      });
      assert.equal(createRes.status, 201);
      const created = await createRes.json();
      createdDonationIds.push(created.donation.id);
      assert.equal(created.donation.status, 'available');
      assert.equal(created.donation.allocatedQuantity, 0);
      assert.equal(created.donation.fulfilledQuantity, 0);
      assert.equal(created.donation.remainingQuantity, 6);
      assert.equal(created.donation.hasVerifiedLocation, true);
      assert.deepEqual(created.donation.location.coordinates, [77.209, 28.6139]);

      // Direct DB persistence check for newly created donation
      const persisted = await Donation.findById(created.donation.id).lean();
      assert.ok(persisted);
      assert.equal(persisted.quantity, 6);
      assert.equal(persisted.allocatedQuantity, 0);
      assert.equal(persisted.fulfilledQuantity, 0);
      assert.equal(persisted.pickupAddress, '101 Integration Secret Lane');
      assert.deepEqual(persisted.location.coordinates, [77.209, 28.6139]);

      // Create second donation (jackets, dropoff) to verify filters, pagination, and donor self-cancel
      const createRes2 = await fetch(`${integrationUrl}/api/donations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: regA.cookie,
          'X-CSRF-Token': regA.body.csrfToken,
        },
        body: JSON.stringify({
          donorName: 'Test Donor A Jackets',
          category: 'jackets',
          quantity: 3,
          condition: 'new',
          fulfillmentPreference: 'dropoff',
          notes: `JacketBatch-${suffix}`,
        }),
      });
      assert.equal(createRes2.status, 201);
      const created2 = await createRes2.json();
      createdDonationIds.push(created2.donation.id);

      // Insert a legacy raw document without the Phase 3 fields to verify backward compatibility
      const legacyInsert = await Donation.collection.insertOne({
        donor: new mongoose.Types.ObjectId(regA.body.user.id),
        donorName: `Legacy Donor ${suffix}`,
        contactEmail: '',
        contactPhone: '',
        category: 'winter_essentials',
        quantity: 4,
        condition: 'good',
        fulfillmentPreference: 'dropoff',
        pickupAddress: '',
        notes: `LegacyBatch-${suffix}`,
        status: 'available',
        statusHistory: [],
        createdAt: new Date(Date.now() - 10_000),
        updatedAt: new Date(Date.now() - 10_000),
      });
      createdDonationIds.push(legacyInsert.insertedId.toString());

      const legacyRead = await fetch(`${integrationUrl}/api/donations/${legacyInsert.insertedId}`, {
        headers: { Cookie: regA.cookie },
      });
      assert.equal(legacyRead.status, 200);
      const legacyBody = await legacyRead.json();
      assert.equal(legacyBody.donation.allocatedQuantity, 0);
      assert.equal(legacyBody.donation.fulfilledQuantity, 0);
      assert.equal(legacyBody.donation.remainingQuantity, 4);
      assert.equal(legacyBody.donation.location, null);
      assert.equal(legacyBody.donation.pickupWindow, null);
      assert.equal(legacyBody.donation.hasVerifiedLocation, false);

      // Filters & pagination check for Donor A (3 total records)
      const page1 = await fetch(`${integrationUrl}/api/donations?page=1&limit=2`, {
        headers: { Cookie: regA.cookie },
      });
      assert.equal(page1.status, 200);
      const page1Body = await page1.json();
      assert.equal(page1Body.donations.length, 2);
      assert.equal(page1Body.pagination.total, 3);
      assert.equal(page1Body.pagination.totalPages, 2);
      assert.equal(page1Body.pagination.hasNextPage, true);
      assert.equal(page1Body.pagination.hasPrevPage, false);

      const filteredCat = await fetch(`${integrationUrl}/api/donations?category=jackets`, {
        headers: { Cookie: regA.cookie },
      });
      const filteredCatBody = await filteredCat.json();
      assert.equal(filteredCatBody.donations.length, 1);
      assert.equal(filteredCatBody.donations[0].id, created2.donation.id);

      const filteredSearch = await fetch(
        `${integrationUrl}/api/donations?search=${encodeURIComponent(`LegacyBatch-${suffix}`)}`,
        { headers: { Cookie: regA.cookie } }
      );
      const filteredSearchBody = await filteredSearch.json();
      assert.equal(filteredSearchBody.donations.length, 1);
      assert.equal(filteredSearchBody.donations[0].id, legacyInsert.insertedId.toString());

      // Donor A can cancel their own available unallocated donation (200)
      const selfCancel = await fetch(
        `${integrationUrl}/api/donations/${created2.donation.id}/status`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Cookie: regA.cookie,
            'X-CSRF-Token': regA.body.csrfToken,
          },
          body: JSON.stringify({ status: 'cancelled', note: 'Donor changed plans' }),
        }
      );
      assert.equal(selfCancel.status, 200);
      assert.equal((await selfCancel.json()).donation.status, 'cancelled');

      const filteredCancelled = await fetch(`${integrationUrl}/api/donations?status=cancelled`, {
        headers: { Cookie: regA.cookie },
      });
      const filteredCancelledBody = await filteredCancelled.json();
      assert.equal(filteredCancelledBody.donations.length, 1);
      assert.equal(filteredCancelledBody.donations[0].id, created2.donation.id);

      // Donor A cannot cancel once allocatedQuantity > 0 (409 ALLOCATED_DONATION_LOCKED)
      await Donation.updateOne(
        { _id: legacyInsert.insertedId },
        { $set: { allocatedQuantity: 2 } }
      );
      const cancelAllocated = await fetch(
        `${integrationUrl}/api/donations/${legacyInsert.insertedId}/status`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Cookie: regA.cookie,
            'X-CSRF-Token': regA.body.csrfToken,
          },
          body: JSON.stringify({ status: 'cancelled' }),
        }
      );
      assert.equal(cancelAllocated.status, 409);
      assert.equal((await cancelAllocated.json()).error.code, 'ALLOCATED_DONATION_LOCKED');

      // 7. Donor B cannot view or cancel Donor A's donation
      const regB = await registerAccount({
        name: 'Test Donor B',
        email: donorBEmail,
        password: testPass,
      });
      assert.equal(regB.response.status, 201);

      const bReadA = await fetch(`${integrationUrl}/api/donations/${created.donation.id}`, {
        headers: { Cookie: regB.cookie },
      });
      assert.equal(bReadA.status, 403);

      const bCancelA = await fetch(`${integrationUrl}/api/donations/${created.donation.id}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: regB.cookie,
          'X-CSRF-Token': regB.body.csrfToken,
        },
        body: JSON.stringify({ status: 'cancelled' }),
      });
      assert.equal(bCancelA.status, 403);

      // 8. Volunteer & shelter_manager receive redacted views (no contact or coordinates) and cannot create/update
      const regVol = await registerAccount({
        name: 'Test Volunteer',
        email: volunteerEmail,
        password: testPass,
      });
      await User.findByIdAndUpdate(regVol.body.user.id, { role: 'volunteer' });

      const volList = await fetch(`${integrationUrl}/api/donations`, {
        headers: { Cookie: regVol.cookie },
      });
      assert.equal(volList.status, 200);
      const volTarget = (await volList.json()).donations.find((d) => d.id === created.donation.id);
      assert.ok(volTarget);
      assert.equal(volTarget.privacyRedacted, true);
      assert.equal(volTarget.hasVerifiedLocation, true);
      assert.equal(volTarget.pickupAddress, undefined);
      assert.equal(volTarget.contactEmail, undefined);
      assert.equal(volTarget.contactPhone, undefined);
      assert.equal(volTarget.location, undefined);
      assert.equal(volTarget.locationMeta, undefined);

      // Search must not leak private pickupAddress for volunteer
      const volAddrSearch = await fetch(
        `${integrationUrl}/api/donations?search=${encodeURIComponent('Integration Secret Lane')}`,
        { headers: { Cookie: regVol.cookie } }
      );
      assert.equal((await volAddrSearch.json()).donations.length, 0);

      const volCreate = await fetch(`${integrationUrl}/api/donations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: regVol.cookie,
          'X-CSRF-Token': regVol.body.csrfToken,
        },
        body: JSON.stringify({
          donorName: 'Vol',
          category: 'jackets',
          quantity: 1,
          condition: 'good',
          fulfillmentPreference: 'dropoff',
        }),
      });
      assert.equal(volCreate.status, 403);

      const regShelter = await registerAccount({
        name: 'Test Shelter Manager',
        email: shelterEmail,
        password: testPass,
      });
      await User.findByIdAndUpdate(regShelter.body.user.id, { role: 'shelter_manager' });

      const shelterDetail = await fetch(`${integrationUrl}/api/donations/${created.donation.id}`, {
        headers: { Cookie: regShelter.cookie },
      });
      assert.equal(shelterDetail.status, 200);
      const shelterDonation = (await shelterDetail.json()).donation;
      assert.equal(shelterDonation.privacyRedacted, true);
      assert.equal(shelterDonation.pickupAddress, undefined);
      assert.equal(shelterDonation.contactEmail, undefined);
      assert.equal(shelterDonation.contactPhone, undefined);
      assert.equal(shelterDonation.location, undefined);
      assert.equal(shelterDonation.locationMeta, undefined);

      const shelterCreate = await fetch(`${integrationUrl}/api/donations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: regShelter.cookie,
          'X-CSRF-Token': regShelter.body.csrfToken,
        },
        body: JSON.stringify({
          donorName: 'Shelter',
          category: 'blankets',
          quantity: 2,
          condition: 'good',
          fulfillmentPreference: 'dropoff',
        }),
      });
      assert.equal(shelterCreate.status, 403);

      const shelterUpdate = await fetch(
        `${integrationUrl}/api/donations/${created.donation.id}/status`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Cookie: regShelter.cookie,
            'X-CSRF-Token': regShelter.body.csrfToken,
          },
          body: JSON.stringify({ status: 'reserved' }),
        }
      );
      assert.equal(shelterUpdate.status, 403);

      // 9. Admin transitions available -> reserved; donor can no longer cancel reserved donation (403)
      const regAdmin = await registerAccount({
        name: 'Test Admin',
        email: adminEmail,
        password: testPass,
      });
      await User.findByIdAndUpdate(regAdmin.body.user.id, { role: 'admin' });

      const invalidSkip = await fetch(
        `${integrationUrl}/api/donations/${created.donation.id}/status`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Cookie: regAdmin.cookie,
            'X-CSRF-Token': regAdmin.body.csrfToken,
          },
          body: JSON.stringify({ status: 'delivered' }),
        }
      );
      assert.equal(invalidSkip.status, 400);

      const reserve = await fetch(`${integrationUrl}/api/donations/${created.donation.id}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: regAdmin.cookie,
          'X-CSRF-Token': regAdmin.body.csrfToken,
        },
        body: JSON.stringify({ status: 'reserved', note: 'Reserved for verification' }),
      });
      assert.equal(reserve.status, 200);
      const reserveBody = await reserve.json();
      assert.equal(reserveBody.donation.status, 'reserved');
      assert.equal(reserveBody.donation.statusHistory.length, 2);

      const donorCancelReserved = await fetch(
        `${integrationUrl}/api/donations/${created.donation.id}/status`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Cookie: regA.cookie,
            'X-CSRF-Token': regA.body.csrfToken,
          },
          body: JSON.stringify({ status: 'cancelled' }),
        }
      );
      assert.equal(donorCancelReserved.status, 403);

      // 10. Logout invalidates session cookie immediately
      const logoutRes = await fetch(`${integrationUrl}/api/auth/logout`, {
        method: 'POST',
        headers: {
          Cookie: regA.cookie,
          'X-CSRF-Token': regA.body.csrfToken,
        },
      });
      assert.equal(logoutRes.status, 200);

      const afterLogout = await fetch(`${integrationUrl}/api/auth/me`, {
        headers: { Cookie: regA.cookie },
      });
      assert.equal(afterLogout.status, 401);

      // 11. Expired session rejected on both /auth/me and protected donation routes
      const loginAgain = await fetch(`${integrationUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: donorAEmail, password: testPass }),
      });
      assert.equal(loginAgain.status, 200);
      const expiredCookie = extractCookieHeader(loginAgain);
      await Session.updateMany(
        { user: regA.body.user.id },
        { $set: { expiresAt: new Date(Date.now() - 60_000) } }
      );
      const expiredMe = await fetch(`${integrationUrl}/api/auth/me`, {
        headers: { Cookie: expiredCookie },
      });
      assert.equal(expiredMe.status, 401);

      const expiredDonations = await fetch(`${integrationUrl}/api/donations`, {
        headers: { Cookie: expiredCookie },
      });
      assert.equal(expiredDonations.status, 401);

      // 12. Rate limiter triggers 429 on repeated login attempts
      let saw429 = false;
      for (let i = 0; i < 12; i += 1) {
        const res = await fetch(`${integrationUrl}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: donorAEmail, password: 'WrongPassword1' }),
        });
        if (res.status === 429) {
          saw429 = true;
          break;
        }
      }
      assert.equal(saw429, true);
    });
  }
);
