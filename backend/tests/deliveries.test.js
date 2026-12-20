import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import mongoose from 'mongoose';
import app from '../src/app.js';
import { Allocation } from '../src/models/Allocation.js';
import { AuditLog } from '../src/models/AuditLog.js';
import { Delivery } from '../src/models/Delivery.js';
import { Donation } from '../src/models/Donation.js';
import { PickupJob } from '../src/models/PickupJob.js';
import { Shelter } from '../src/models/Shelter.js';
import { ShelterRequest } from '../src/models/ShelterRequest.js';
import { Session } from '../src/models/Session.js';
import { User } from '../src/models/User.js';
import { VolunteerProfile } from '../src/models/VolunteerProfile.js';
import { reconcileAllInventory } from '../src/services/deliveryService.js';

function extractCookieHeader(response) {
  const setCookie = response.headers.getSetCookie?.() || [];
  if (setCookie.length === 0) return '';
  return setCookie.map((entry) => entry.split(';')[0]).join('; ');
}

const testMongoUri = (process.env.TEST_MONGODB_URI || '').trim();
const isSafeTestDb = /\/[a-zA-Z0-9_-]*_test(\?|$)/.test(testMongoUri);

describe(
  'Phase 6 — Delivery Lifecycle, Partial Fulfillment, Concurrency & Dashboard (isolated test DB)',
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
    const createdJobIds = [];
    const createdProfileIds = [];
    const createdDeliveryIds = [];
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
        VolunteerProfile.init(),
        PickupJob.init(),
        Delivery.init(),
        AuditLog.init(),
      ]);
      server = http.createServer(app);
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      baseUrl = `http://127.0.0.1:${server.address().port}`;
    });

    after(async () => {
      const entityIds = [
        ...createdDeliveryIds,
        ...createdJobIds,
        ...createdProfileIds,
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
      if (createdDeliveryIds.length > 0 || createdAllocationIds.length > 0) {
        await Delivery.deleteMany({
          $or: [
            ...(createdDeliveryIds.length > 0 ? [{ _id: { $in: createdDeliveryIds } }] : []),
            ...(createdAllocationIds.length > 0 ? [{ allocation: { $in: createdAllocationIds } }] : []),
          ],
        });
      }
      if (createdJobIds.length > 0 || createdAllocationIds.length > 0) {
        await PickupJob.deleteMany({
          $or: [
            ...(createdJobIds.length > 0 ? [{ _id: { $in: createdJobIds } }] : []),
            ...(createdAllocationIds.length > 0 ? [{ allocation: { $in: createdAllocationIds } }] : []),
          ],
        });
      }
      if (createdProfileIds.length > 0 || createdUserIds.length > 0) {
        await VolunteerProfile.deleteMany({
          $or: [
            ...(createdProfileIds.length > 0 ? [{ _id: { $in: createdProfileIds } }] : []),
            ...(createdUserIds.length > 0 ? [{ user: { $in: createdUserIds } }] : []),
          ],
        });
      }
      if (createdAllocationIds.length > 0) {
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

    it('enforces lifecycle, duplicate prevention, partial delivery, concurrency, privacy, exceptions, reconciliation, and dashboard metrics', async () => {
      const suffix = Date.now();
      const pass = 'SecureTest123';
      const donor = await registerAccount('Donor 6', `d6.${suffix}@example.test`, pass, 'donor');
      const otherDonor = await registerAccount('Other Donor', `od6.${suffix}@example.test`, pass, 'donor');
      const mgr = await registerAccount('Mgr 6', `m6.${suffix}@example.test`, pass, 'shelter_manager');
      const admin = await registerAccount('Admin 6', `a6.${suffix}@example.test`, pass, 'admin');
      const vol = await registerAccount('Vol 6', `v6.${suffix}@example.test`, pass, 'volunteer');

      // Setup donation (10 blankets), verified shelter, approved request (10), allocation (10)
      const donRes = await fetch(`${baseUrl}/api/donations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: donor.cookie, 'X-CSRF-Token': donor.csrf },
        body: JSON.stringify({
          donorName: 'Donor 6',
          category: 'blankets',
          quantity: 10,
          condition: 'good',
          fulfillmentPreference: 'pickup',
          pickupAddress: '10 Pickup Lane',
        }),
      });
      const donation = (await donRes.json()).donation;
      createdDonationIds.push(donation.id);

      // Second dropoff donation (4 jackets) to test delivery cancellation + inventory release
      const dropDonRes = await fetch(`${baseUrl}/api/donations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: donor.cookie, 'X-CSRF-Token': donor.csrf },
        body: JSON.stringify({
          donorName: 'Dropoff Donor 6',
          category: 'jackets',
          quantity: 4,
          condition: 'new',
          fulfillmentPreference: 'dropoff',
        }),
      });
      const dropDonation = (await dropDonRes.json()).donation;
      createdDonationIds.push(dropDonation.id);

      const shelterRes = await fetch(`${baseUrl}/api/shelters`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: mgr.cookie, 'X-CSRF-Token': mgr.csrf },
        body: JSON.stringify({
          name: `Shelter 6 ${suffix}`,
          address: '900 Private Shelter St',
          contactPhone: '+91 98000 00006',
          dropOffInstructions: 'Back door bell',
        }),
      });
      const shelter = (await shelterRes.json()).shelter;
      createdShelterIds.push(shelter.id);

      await fetch(`${baseUrl}/api/shelters/${shelter.id}/verification`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ verificationStatus: 'verified' }),
      });

      const req1Res = await fetch(`${baseUrl}/api/shelter-requests`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: mgr.cookie, 'X-CSRF-Token': mgr.csrf },
        body: JSON.stringify({ category: 'blankets', quantityRequested: 10, urgency: 'critical' }),
      });
      const req1 = (await req1Res.json()).request;
      createdRequestIds.push(req1.id);

      const req2Res = await fetch(`${baseUrl}/api/shelter-requests`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: mgr.cookie, 'X-CSRF-Token': mgr.csrf },
        body: JSON.stringify({ category: 'jackets', quantityRequested: 4, urgency: 'normal' }),
      });
      const req2 = (await req2Res.json()).request;
      createdRequestIds.push(req2.id);

      await fetch(`${baseUrl}/api/shelter-requests/${req1.id}/review`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ decision: 'approve' }),
      });
      await fetch(`${baseUrl}/api/shelter-requests/${req2.id}/review`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ decision: 'approve' }),
      });

      const volProfRes = await fetch(`${baseUrl}/api/volunteers/me`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: vol.cookie, 'X-CSRF-Token': vol.csrf },
        body: JSON.stringify({ vehicleType: 'van', maxItemCapacity: 30, isAvailable: true }),
      });
      const volProf = (await volProfRes.json()).profile;
      createdProfileIds.push(volProf.id);

      await fetch(`${baseUrl}/api/volunteers/${volProf.id}/verification`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ verificationStatus: 'verified' }),
      });

      const alloc1Res = await fetch(`${baseUrl}/api/allocations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({
          donationId: donation.id,
          shelterRequestId: req1.id,
          quantity: 10,
          fulfillmentMode: 'volunteer_pickup',
        }),
      });
      const alloc1 = (await alloc1Res.json()).allocation;
      createdAllocationIds.push(alloc1.id);

      // Delivery cannot be created before pickup job exists for volunteer_pickup (409)
      const noJobDelivery = await fetch(`${baseUrl}/api/deliveries`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ allocationId: alloc1.id }),
      });
      assert.equal(noJobDelivery.status, 409);

      const jobRes = await fetch(`${baseUrl}/api/pickups`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ allocationId: alloc1.id, pickupZone: 'West Zone' }),
      });
      const job = (await jobRes.json()).pickupJob;
      createdJobIds.push(job.id);

      await fetch(`${baseUrl}/api/pickups/${job.id}/claim`, {
        method: 'POST',
        headers: { Cookie: vol.cookie, 'X-CSRF-Token': vol.csrf },
      });

      const delRes = await fetch(`${baseUrl}/api/deliveries`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ allocationId: alloc1.id }),
      });
      assert.equal(delRes.status, 201);
      const delivery = (await delRes.json()).delivery;
      createdDeliveryIds.push(delivery.id);

      // Duplicate delivery for same allocation rejected (409)
      const dupDel = await fetch(`${baseUrl}/api/deliveries`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ allocationId: alloc1.id }),
      });
      assert.equal(dupDel.status, 409);

      // Cannot start transit before pickup is marked picked_up (409 PICKUP_NOT_COMPLETED)
      const earlyTransit = await fetch(`${baseUrl}/api/deliveries/${delivery.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: vol.cookie, 'X-CSRF-Token': vol.csrf },
        body: JSON.stringify({ status: 'in_transit' }),
      });
      assert.equal(earlyTransit.status, 409);
      assert.equal((await earlyTransit.json()).error.code, 'PICKUP_NOT_COMPLETED');

      // Complete pickup first
      await fetch(`${baseUrl}/api/pickups/${job.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: vol.cookie, 'X-CSRF-Token': vol.csrf },
        body: JSON.stringify({ status: 'en_route_pickup' }),
      });
      await fetch(`${baseUrl}/api/pickups/${job.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: vol.cookie, 'X-CSRF-Token': vol.csrf },
        body: JSON.stringify({ status: 'picked_up' }),
      });

      // Unrelated donor blocked (403); owning donor gets redacted shelter view
      const otherDonorRead = await fetch(`${baseUrl}/api/deliveries/${delivery.id}`, {
        headers: { Cookie: otherDonor.cookie },
      });
      assert.equal(otherDonorRead.status, 403);

      const donorRead = await fetch(`${baseUrl}/api/deliveries/${delivery.id}`, {
        headers: { Cookie: donor.cookie },
      });
      const donorDel = (await donorRead.json()).delivery;
      assert.equal(donorDel.privacyRedacted, true);
      assert.equal(donorDel.shelter.address, undefined);

      // Start transit -> report exception -> admin resumes -> arrived
      const startTransit = await fetch(`${baseUrl}/api/deliveries/${delivery.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: vol.cookie, 'X-CSRF-Token': vol.csrf },
        body: JSON.stringify({ status: 'in_transit' }),
      });
      assert.equal(startTransit.status, 200);

      const excRes = await fetch(`${baseUrl}/api/deliveries/${delivery.id}/exception`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: vol.cookie, 'X-CSRF-Token': vol.csrf },
        body: JSON.stringify({ reason: 'recipient_unavailable', notes: 'Gate locked temporarily' }),
      });
      assert.equal(excRes.status, 200);
      assert.equal((await excRes.json()).delivery.status, 'exception');

      await fetch(`${baseUrl}/api/deliveries/${delivery.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ status: 'in_transit' }),
      });

      const arrivedRes = await fetch(`${baseUrl}/api/deliveries/${delivery.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: vol.cookie, 'X-CSRF-Token': vol.csrf },
        body: JSON.stringify({ status: 'arrived' }),
      });
      assert.equal(arrivedRes.status, 200);

      // Volunteer cannot self-confirm delivery (403)
      const volConfirm = await fetch(`${baseUrl}/api/deliveries/${delivery.id}/confirm`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: vol.cookie, 'X-CSRF-Token': vol.csrf },
        body: JSON.stringify({ deliveredQuantity: 10 }),
      });
      assert.equal(volConfirm.status, 403);

      // Over-delivery rejected (400 OVER_DELIVERY_REJECTED)
      const overDel = await fetch(`${baseUrl}/api/deliveries/${delivery.id}/confirm`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: mgr.cookie, 'X-CSRF-Token': mgr.csrf },
        body: JSON.stringify({ deliveredQuantity: 11 }),
      });
      assert.equal(overDel.status, 400);
      assert.equal((await overDel.json()).error.code, 'OVER_DELIVERY_REJECTED');

      // CONCURRENT PARTIAL DELIVERY CONFIRMATION RACE: 2 parallel confirms for 6/10
      // Exactly 1 succeeds (200), 1 fails (409); inventory incremented ONCE (6, NOT 12!)
      const confirmRace = await Promise.all([
        fetch(`${baseUrl}/api/deliveries/${delivery.id}/confirm`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Cookie: mgr.cookie, 'X-CSRF-Token': mgr.csrf },
          body: JSON.stringify({ deliveredQuantity: 6, recipientName: 'Desk Lead', confirmationNote: '4 blankets damaged' }),
        }),
        fetch(`${baseUrl}/api/deliveries/${delivery.id}/confirm`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
          body: JSON.stringify({ deliveredQuantity: 6, recipientName: 'Admin Confirm' }),
        }),
      ]);
      const confirmStatuses = confirmRace.map((r) => r.status).sort();
      assert.deepEqual(confirmStatuses, [200, 409]);

      // Verify PARTIAL delivery did NOT mark donation/request/allocation fully completed
      const afterPartialDon = await Donation.findById(donation.id).lean();
      const afterPartialReq = await ShelterRequest.findById(req1.id).lean();
      const afterPartialAlloc = await Allocation.findById(alloc1.id).lean();
      assert.equal(afterPartialDon.fulfilledQuantity, 6);
      assert.notEqual(afterPartialDon.status, 'delivered');
      assert.equal(afterPartialReq.quantityDelivered, 6);
      assert.equal(afterPartialReq.status, 'partially_fulfilled');
      assert.equal(afterPartialAlloc.status, 'in_transit');

      // Volunteer loses shelter private address once delivery is completed
      const volAfterDel = await fetch(`${baseUrl}/api/deliveries/${delivery.id}`, {
        headers: { Cookie: vol.cookie },
      });
      assert.equal((await volAfterDel.json()).delivery.shelter.address, undefined);

      // Dropoff delivery cancellation safely releases parent allocation & inventory
      const alloc2Res = await fetch(`${baseUrl}/api/allocations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({
          donationId: dropDonation.id,
          shelterRequestId: req2.id,
          quantity: 4,
          fulfillmentMode: 'donor_dropoff',
        }),
      });
      const alloc2 = (await alloc2Res.json()).allocation;
      createdAllocationIds.push(alloc2.id);

      const del2Res = await fetch(`${baseUrl}/api/deliveries`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ allocationId: alloc2.id }),
      });
      const del2 = (await del2Res.json()).delivery;
      createdDeliveryIds.push(del2.id);

      const cancelDel2 = await fetch(`${baseUrl}/api/deliveries/${del2.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ status: 'cancelled', note: 'Donor withdrew dropoff' }),
      });
      assert.equal(cancelDel2.status, 200);

      const releasedDropDon = await Donation.findById(dropDonation.id).lean();
      const releasedReq2 = await ShelterRequest.findById(req2.id).lean();
      assert.equal(releasedDropDon.allocatedQuantity, 0);
      assert.equal(releasedDropDon.status, 'available');
      assert.equal(releasedReq2.quantityAllocated, 0);
      assert.equal(releasedReq2.status, 'open');

      // Reconciliation passes
      const recRes = await fetch(`${baseUrl}/api/deliveries/reconcile`, {
        headers: { Cookie: admin.cookie },
      });
      assert.equal(recRes.status, 200);
      assert.equal((await recRes.json()).reconciliation.inSync, true);

      // Drift detection check
      await Donation.updateOne({ _id: donation.id }, { $inc: { fulfilledQuantity: 1 } });
      assert.equal((await reconcileAllInventory()).inSync, false);
      await Donation.updateOne({ _id: donation.id }, { $inc: { fulfilledQuantity: -1 } });
      assert.equal((await reconcileAllInventory()).inSync, true);

      // Real Dashboard summary check (admin vs donor scope)
      const adminDash = (await (await fetch(`${baseUrl}/api/dashboard/summary`, { headers: { Cookie: admin.cookie } })).json()).dashboard;
      assert.equal(adminDash.donations.totalQuantity, 14);
      assert.equal(adminDash.donations.allocatedQuantity, 10);
      assert.equal(adminDash.donations.remainingQuantity, 4);
      assert.equal(adminDash.deliveries.deliveredCount, 1);
      assert.equal(adminDash.deliveries.deliveredItemQuantity, 6);
      assert.equal(adminDash.deliveries.cancelledCount, 1);
      assert.ok(Array.isArray(adminDash.recentAudit));

      const donorDash = (await (await fetch(`${baseUrl}/api/dashboard/summary`, { headers: { Cookie: donor.cookie } })).json()).dashboard;
      assert.equal(donorDash.pickupJobs, null);
      assert.equal(donorDash.recentAudit, null);
      assert.equal(donorDash.deliveries.deliveredItemQuantity, 6);
    });
  }
);
