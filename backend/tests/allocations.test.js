import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import mongoose from 'mongoose';
import app from '../src/app.js';
import { Allocation } from '../src/models/Allocation.js';
import { AuditLog } from '../src/models/AuditLog.js';
import { Donation } from '../src/models/Donation.js';
import { PickupJob } from '../src/models/PickupJob.js';
import { Shelter } from '../src/models/Shelter.js';
import { ShelterRequest } from '../src/models/ShelterRequest.js';
import { Session } from '../src/models/Session.js';
import { User } from '../src/models/User.js';
import {
  compensateAllocationReservation,
  reconcileInventoryCounts,
} from '../src/services/allocationService.js';

function extractCookieHeader(response) {
  const setCookie = response.headers.getSetCookie?.() || [];
  if (setCookie.length === 0) return '';
  return setCookie.map((entry) => entry.split(';')[0]).join('; ');
}

const testMongoUri = (process.env.TEST_MONGODB_URI || '').trim();
const isSafeTestDb = /\/[a-zA-Z0-9_-]*_test(\?|$)/.test(testMongoUri);

describe(
  'Phase 5A — Atomic Allocations, Concurrency & Reconciliation (isolated test DB)',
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
    const createdShelterIds = [];
    const createdRequestIds = [];
    const createdAllocationIds = [];
    let server;
    let baseUrl;

    before(async () => {
      await mongoose.connect(testMongoUri, { serverSelectionTimeoutMS: 5000 });
      await Promise.all([
        User.init(),
        Session.init(),
        Donation.init(),
        Shelter.init(),
        ShelterRequest.init(),
        Allocation.init(),
        PickupJob.init(),
        AuditLog.init(),
      ]);
      server = http.createServer(app);
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      baseUrl = `http://127.0.0.1:${server.address().port}`;
    });

    after(async () => {
      const entityIds = [
        ...createdAllocationIds,
        ...createdRequestIds,
        ...createdShelterIds,
        ...createdDonationIds,
      ];
      if (createdUserIds.length > 0 || entityIds.length > 0) {
        await AuditLog.deleteMany({
          $or: [
            ...(createdUserIds.length > 0 ? [{ actor: { $in: createdUserIds } }] : []),
            ...(entityIds.length > 0 ? [{ entityId: { $in: entityIds } }] : []),
          ],
        });
      }
      if (createdAllocationIds.length > 0) {
        await PickupJob.deleteMany({ allocation: { $in: createdAllocationIds } });
        await Allocation.deleteMany({ _id: { $in: createdAllocationIds } });
      }
      if (createdRequestIds.length > 0 || createdShelterIds.length > 0) {
        await ShelterRequest.deleteMany({
          $or: [
            ...(createdRequestIds.length > 0 ? [{ _id: { $in: createdRequestIds } }] : []),
            ...(createdShelterIds.length > 0 ? [{ shelter: { $in: createdShelterIds } }] : []),
          ],
        });
      }
      if (createdShelterIds.length > 0 || createdUserIds.length > 0) {
        await Shelter.deleteMany({
          $or: [
            ...(createdShelterIds.length > 0 ? [{ _id: { $in: createdShelterIds } }] : []),
            ...(createdUserIds.length > 0 ? [{ manager: { $in: createdUserIds } }] : []),
          ],
        });
      }
      if (createdDonationIds.length > 0 || createdUserIds.length > 0) {
        await Donation.deleteMany({
          $or: [
            ...(createdDonationIds.length > 0 ? [{ _id: { $in: createdDonationIds } }] : []),
            ...(createdUserIds.length > 0 ? [{ donor: { $in: createdUserIds } }] : []),
          ],
        });
      }
      if (createdUserIds.length > 0) {
        await Session.deleteMany({ user: { $in: createdUserIds } });
        await User.deleteMany({ _id: { $in: createdUserIds } });
      }
      await new Promise((resolve) => server.close(resolve));
      await mongoose.disconnect();
    });

    async function registerAccount(name, email, password, role = 'donor') {
      const res = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password }),
      });
      const body = await res.json();
      createdUserIds.push(body.user.id);
      if (role !== 'donor') {
        await User.findByIdAndUpdate(body.user.id, { role });
      }
      return { body, cookie: extractCookieHeader(res), csrf: body.csrfToken };
    }

    it('enforces limits, category match, concurrency, cancellation, compensation, and reconciliation', async () => {
      const suffix = Date.now();
      const pass = 'SecureTest123';
      const donor = await registerAccount('Donor 5A', `d5a.${suffix}@example.test`, pass, 'donor');
      const mgr = await registerAccount('Mgr 5A', `m5a.${suffix}@example.test`, pass, 'shelter_manager');
      const admin = await registerAccount('Admin 5A', `a5a.${suffix}@example.test`, pass, 'admin');

      // Create donation (10 blankets)
      const donRes = await fetch(`${baseUrl}/api/donations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: donor.cookie,
          'X-CSRF-Token': donor.csrf,
        },
        body: JSON.stringify({
          donorName: 'Donor 5A',
          category: 'blankets',
          quantity: 10,
          condition: 'good',
          fulfillmentPreference: 'pickup',
          pickupAddress: '10 Allocation Street',
        }),
      });
      assert.equal(donRes.status, 201);
      const donation = (await donRes.json()).donation;
      createdDonationIds.push(donation.id);

      // Create verified shelter
      const shelterRes = await fetch(`${baseUrl}/api/shelters`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: mgr.cookie,
          'X-CSRF-Token': mgr.csrf,
        },
        body: JSON.stringify({ name: `Shelter 5A ${suffix}`, address: '20 Shelter Road' }),
      });
      const shelter = (await shelterRes.json()).shelter;
      createdShelterIds.push(shelter.id);

      await fetch(`${baseUrl}/api/shelters/${shelter.id}/verification`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
          'X-CSRF-Token': admin.csrf,
        },
        body: JSON.stringify({ verificationStatus: 'verified' }),
      });

      // Create approved blankets request (12) and approved jackets request (5)
      const reqBlanketsRes = await fetch(`${baseUrl}/api/shelter-requests`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: mgr.cookie,
          'X-CSRF-Token': mgr.csrf,
        },
        body: JSON.stringify({ category: 'blankets', quantityRequested: 12, urgency: 'high' }),
      });
      const reqBlankets = (await reqBlanketsRes.json()).request;
      createdRequestIds.push(reqBlankets.id);

      const reqJacketsRes = await fetch(`${baseUrl}/api/shelter-requests`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: mgr.cookie,
          'X-CSRF-Token': mgr.csrf,
        },
        body: JSON.stringify({ category: 'jackets', quantityRequested: 5, urgency: 'normal' }),
      });
      const reqJackets = (await reqJacketsRes.json()).request;
      createdRequestIds.push(reqJackets.id);

      await fetch(`${baseUrl}/api/shelter-requests/${reqBlankets.id}/review`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ decision: 'approve' }),
      });
      await fetch(`${baseUrl}/api/shelter-requests/${reqJackets.id}/review`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ decision: 'approve' }),
      });

      // Non-admin cannot allocate (403)
      const nonAdminAlloc = await fetch(`${baseUrl}/api/allocations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: mgr.cookie, 'X-CSRF-Token': mgr.csrf },
        body: JSON.stringify({ donationId: donation.id, shelterRequestId: reqBlankets.id, quantity: 2 }),
      });
      assert.equal(nonAdminAlloc.status, 403);

      // Category mismatch rejected (400)
      const mismatch = await fetch(`${baseUrl}/api/allocations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ donationId: donation.id, shelterRequestId: reqJackets.id, quantity: 2 }),
      });
      assert.equal(mismatch.status, 400);
      assert.equal((await mismatch.json()).error.code, 'CATEGORY_MISMATCH');

      // Over-allocation rejected (409)
      const tooMuch = await fetch(`${baseUrl}/api/allocations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ donationId: donation.id, shelterRequestId: reqBlankets.id, quantity: 11 }),
      });
      assert.equal(tooMuch.status, 409);

      // Concurrent allocation race: 5 parallel requests for 6 items from a 10-item donation
      // Exactly 1 must succeed (201) and 4 must fail (409)
      const raceResults = await Promise.all(
        Array.from({ length: 5 }, () =>
          fetch(`${baseUrl}/api/allocations`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: admin.cookie,
              'X-CSRF-Token': admin.csrf,
            },
            body: JSON.stringify({
              donationId: donation.id,
              shelterRequestId: reqBlankets.id,
              quantity: 6,
              fulfillmentMode: 'volunteer_pickup',
            }),
          }).then(async (r) => ({ status: r.status, body: await r.json() }))
        )
      );

      const winners = raceResults.filter((r) => r.status === 201);
      const losers = raceResults.filter((r) => r.status === 409);
      assert.equal(winners.length, 1);
      assert.equal(losers.length, 4);

      const allocationId = winners[0].body.allocation.id;
      createdAllocationIds.push(allocationId);

      // Verify exact DB counts after race
      const afterRaceDon = await Donation.findById(donation.id).lean();
      const afterRaceReq = await ShelterRequest.findById(reqBlankets.id).lean();
      assert.equal(afterRaceDon.allocatedQuantity, 6);
      assert.equal(afterRaceDon.status, 'reserved');
      assert.equal(afterRaceReq.quantityAllocated, 6);
      assert.equal(afterRaceReq.status, 'partially_fulfilled');

      // Admin cannot cancel donation while allocated (409)
      const cancelDonLocked = await fetch(`${baseUrl}/api/donations/${donation.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ status: 'cancelled' }),
      });
      assert.equal(cancelDonLocked.status, 409);

      // Reconciliation reports inSync: true
      const recOk = await fetch(`${baseUrl}/api/allocations/reconcile`, {
        headers: { Cookie: admin.cookie },
      });
      assert.equal(recOk.status, 200);
      assert.equal((await recOk.json()).reconciliation.inSync, true);

      // Partial-failure compensation test: simulate reserved qty then compensate
      await Donation.updateOne({ _id: donation.id }, { $inc: { allocatedQuantity: 2 } });
      await ShelterRequest.updateOne({ _id: reqBlankets.id }, { $inc: { quantityAllocated: 2 } });
      const driftReport = await reconcileInventoryCounts();
      assert.equal(driftReport.inSync, false);
      assert.ok(driftReport.donationMismatches.length >= 1);

      const compRes = await compensateAllocationReservation({
        donationReserved: true,
        requestReserved: true,
        donationId: donation.id,
        requestId: reqBlankets.id,
        quantity: 2,
      });
      assert.equal(compRes.donationReleased, true);
      assert.equal(compRes.requestReleased, true);
      assert.equal((await reconcileInventoryCounts()).inSync, true);

      // Concurrent double-cancel race: exactly 1 succeeds (200), 1 fails (409)
      const cancelRace = await Promise.all([
        fetch(`${baseUrl}/api/allocations/${allocationId}/cancel`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
          body: JSON.stringify({ reason: 'Race cancel 1' }),
        }),
        fetch(`${baseUrl}/api/allocations/${allocationId}/cancel`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
          body: JSON.stringify({ reason: 'Race cancel 2' }),
        }),
      ]);
      const cancelStatuses = cancelRace.map((r) => r.status).sort();
      assert.deepEqual(cancelStatuses, [200, 409]);

      // Verify full inventory release and status restoration
      const releasedDon = await Donation.findById(donation.id).lean();
      const releasedReq = await ShelterRequest.findById(reqBlankets.id).lean();
      assert.equal(releasedDon.allocatedQuantity, 0);
      assert.equal(releasedDon.status, 'available');
      assert.equal(releasedReq.quantityAllocated, 0);
      assert.equal(releasedReq.status, 'open');

      const auditActions = await AuditLog.find({ entityId: allocationId }).distinct('action');
      assert.ok(auditActions.includes('allocation.created'));
      assert.ok(auditActions.includes('allocation.cancelled'));
    });
  }
);
