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
import { VolunteerProfile } from '../src/models/VolunteerProfile.js';

function extractCookieHeader(response) {
  const setCookie = response.headers.getSetCookie?.() || [];
  if (setCookie.length === 0) return '';
  return setCookie.map((entry) => entry.split(';')[0]).join('; ');
}

const testMongoUri = (process.env.TEST_MONGODB_URI || '').trim();
const isSafeTestDb = /\/[a-zA-Z0-9_-]*_test(\?|$)/.test(testMongoUri);

describe(
  'Phase 5B — Volunteer Profiles, Pickup Jobs, Claim Races & Privacy (isolated test DB)',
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
        AuditLog.init(),
      ]);
      server = http.createServer(app);
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      baseUrl = `http://127.0.0.1:${server.address().port}`;
    });

    after(async () => {
      const entityIds = [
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

    it('enforces volunteer verification, PII redaction, concurrent claim race, assignment, and pickup lifecycle', async () => {
      const suffix = Date.now();
      const pass = 'SecureTest123';

      const donor = await registerAccount('Donor 5B', `d5b.${suffix}@example.test`, pass, 'donor');
      const mgr = await registerAccount('Mgr 5B', `m5b.${suffix}@example.test`, pass, 'shelter_manager');
      const admin = await registerAccount('Admin 5B', `a5b.${suffix}@example.test`, pass, 'admin');
      const vol1 = await registerAccount('Vol One', `v1.${suffix}@example.test`, pass, 'volunteer');
      const vol2 = await registerAccount('Vol Two', `v2.${suffix}@example.test`, pass, 'volunteer');

      // Setup donation, verified shelter, approved request, active allocation
      const donRes = await fetch(`${baseUrl}/api/donations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: donor.cookie, 'X-CSRF-Token': donor.csrf },
        body: JSON.stringify({
          donorName: 'Private Donor 5B',
          contactEmail: `private.${suffix}@example.test`,
          contactPhone: '+91 99999 00055',
          category: 'jackets',
          quantity: 8,
          condition: 'good',
          fulfillmentPreference: 'pickup',
          pickupAddress: '777 Secret Donor Street',
        }),
      });
      const donation = (await donRes.json()).donation;
      createdDonationIds.push(donation.id);

      const shelterRes = await fetch(`${baseUrl}/api/shelters`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: mgr.cookie, 'X-CSRF-Token': mgr.csrf },
        body: JSON.stringify({ name: `Shelter 5B ${suffix}`, address: '88 Shelter Blvd' }),
      });
      const shelter = (await shelterRes.json()).shelter;
      createdShelterIds.push(shelter.id);

      await fetch(`${baseUrl}/api/shelters/${shelter.id}/verification`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ verificationStatus: 'verified' }),
      });

      const reqRes = await fetch(`${baseUrl}/api/shelter-requests`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: mgr.cookie, 'X-CSRF-Token': mgr.csrf },
        body: JSON.stringify({ category: 'jackets', quantityRequested: 8, urgency: 'high' }),
      });
      const shelterReq = (await reqRes.json()).request;
      createdRequestIds.push(shelterReq.id);

      await fetch(`${baseUrl}/api/shelter-requests/${shelterReq.id}/review`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ decision: 'approve' }),
      });

      const allocRes = await fetch(`${baseUrl}/api/allocations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({
          donationId: donation.id,
          shelterRequestId: shelterReq.id,
          quantity: 8,
          fulfillmentMode: 'volunteer_pickup',
        }),
      });
      const allocation = (await allocRes.json()).allocation;
      createdAllocationIds.push(allocation.id);

      // Admin publishes pickup job (generalized zone only)
      const jobRes = await fetch(`${baseUrl}/api/pickups`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ allocationId: allocation.id, pickupZone: 'North District' }),
      });
      assert.equal(jobRes.status, 201);
      const job = (await jobRes.json()).pickupJob;
      createdJobIds.push(job.id);

      // Unverified vol1 cannot see open jobs or claim (403)
      const p1Res = await fetch(`${baseUrl}/api/volunteers/me`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: vol1.cookie, 'X-CSRF-Token': vol1.csrf },
        body: JSON.stringify({
          vehicleType: 'car',
          maxItemCapacity: 20,
          serviceArea: 'North District',
          isAvailable: true,
          verificationStatus: 'verified', // ignored
        }),
      });
      const p1 = (await p1Res.json()).profile;
      createdProfileIds.push(p1.id);
      assert.equal(p1.verificationStatus, 'pending');

      const unverifiedClaim = await fetch(`${baseUrl}/api/pickups/${job.id}/claim`, {
        method: 'POST',
        headers: { Cookie: vol1.cookie, 'X-CSRF-Token': vol1.csrf },
      });
      assert.equal(unverifiedClaim.status, 403);

      // Create & verify both volunteers
      const p2Res = await fetch(`${baseUrl}/api/volunteers/me`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: vol2.cookie, 'X-CSRF-Token': vol2.csrf },
        body: JSON.stringify({ vehicleType: 'van', maxItemCapacity: 30, isAvailable: true }),
      });
      const p2 = (await p2Res.json()).profile;
      createdProfileIds.push(p2.id);

      await fetch(`${baseUrl}/api/volunteers/${p1.id}/verification`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ verificationStatus: 'verified' }),
      });
      await fetch(`${baseUrl}/api/volunteers/${p2.id}/verification`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ verificationStatus: 'verified' }),
      });

      // Donor blocked from browsing pickups (403)
      const donorJobs = await fetch(`${baseUrl}/api/pickups`, { headers: { Cookie: donor.cookie } });
      assert.equal(donorJobs.status, 403);

      // Verified volunteer sees open job WITHOUT donor contact info or street address
      const openList = await fetch(`${baseUrl}/api/pickups`, { headers: { Cookie: vol1.cookie } });
      const listedJob = (await openList.json()).pickupJobs.find((j) => j.id === job.id);
      assert.ok(listedJob);
      assert.equal(listedJob.privacyRedacted, true);
      assert.equal(listedJob.pickupDetails, undefined);

      // CONCURRENT CLAIM RACE: vol1 and vol2 claim simultaneously — exactly 1 gets 200, 1 gets 409!
      const claimRace = await Promise.all([
        fetch(`${baseUrl}/api/pickups/${job.id}/claim`, {
          method: 'POST',
          headers: { Cookie: vol1.cookie, 'X-CSRF-Token': vol1.csrf },
        }).then(async (r) => ({ who: vol1, userId: vol1.body.user.id, status: r.status, body: await r.json() })),
        fetch(`${baseUrl}/api/pickups/${job.id}/claim`, {
          method: 'POST',
          headers: { Cookie: vol2.cookie, 'X-CSRF-Token': vol2.csrf },
        }).then(async (r) => ({ who: vol2, userId: vol2.body.user.id, status: r.status, body: await r.json() })),
      ]);

      const winner = claimRace.find((r) => r.status === 200);
      const loser = claimRace.find((r) => r.status === 409);
      assert.ok(winner);
      assert.ok(loser);
      assert.equal(winner.body.pickupJob.privacyRedacted, false);
      assert.equal(winner.body.pickupJob.pickupDetails.pickupAddress, '777 Secret Donor Street');

      // Loser volunteer cannot read or update winner's job (403)
      const loserRead = await fetch(`${baseUrl}/api/pickups/${job.id}`, {
        headers: { Cookie: loser.who.cookie },
      });
      assert.equal(loserRead.status, 403);

      const loserUpdate = await fetch(`${baseUrl}/api/pickups/${job.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: loser.who.cookie, 'X-CSRF-Token': loser.who.csrf },
        body: JSON.stringify({ status: 'en_route_pickup' }),
      });
      assert.equal(loserUpdate.status, 403);

      // Invalid status skip (accepted -> picked_up) rejected (400)
      const skipRes = await fetch(`${baseUrl}/api/pickups/${job.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: winner.who.cookie, 'X-CSRF-Token': winner.who.csrf },
        body: JSON.stringify({ status: 'picked_up' }),
      });
      assert.equal(skipRes.status, 400);

      // Volunteer releases back to open; donor details redacted again; admin reassigns to loser
      const releaseRes = await fetch(`${baseUrl}/api/pickups/${job.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: winner.who.cookie, 'X-CSRF-Token': winner.who.csrf },
        body: JSON.stringify({ status: 'open', note: 'Vehicle flat tire' }),
      });
      assert.equal(releaseRes.status, 200);
      assert.equal((await releaseRes.json()).pickupJob.privacyRedacted, true);

      const assignRes = await fetch(`${baseUrl}/api/pickups/${job.id}/assign`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ volunteerUserId: loser.userId }),
      });
      assert.equal(assignRes.status, 200);

      // Shelter manager sees job redacted (no donor PII)
      const mgrJobs = await fetch(`${baseUrl}/api/pickups`, { headers: { Cookie: mgr.cookie } });
      const mgrJob = (await mgrJobs.json()).pickupJobs.find((j) => j.id === job.id);
      assert.ok(mgrJob);
      assert.equal(mgrJob.privacyRedacted, true);
      assert.equal(mgrJob.pickupDetails, undefined);

      // Assigned volunteer advances assigned -> en_route_pickup -> picked_up
      const enRoute = await fetch(`${baseUrl}/api/pickups/${job.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: loser.who.cookie, 'X-CSRF-Token': loser.who.csrf },
        body: JSON.stringify({ status: 'en_route_pickup' }),
      });
      assert.equal(enRoute.status, 200);

      const pickedUp = await fetch(`${baseUrl}/api/pickups/${job.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: loser.who.cookie, 'X-CSRF-Token': loser.who.csrf },
        body: JSON.stringify({ status: 'picked_up' }),
      });
      assert.equal(pickedUp.status, 200);
      const pickedUpBody = (await pickedUp.json()).pickupJob;
      // PII revoked once picked_up!
      assert.equal(pickedUpBody.privacyRedacted, true);
      assert.equal(pickedUpBody.pickupDetails, undefined);

      // Cannot cancel allocation once picked_up (409 PICKUP_ALREADY_COLLECTED)
      const cancelAfterPickup = await fetch(`${baseUrl}/api/allocations/${allocation.id}/cancel`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ reason: 'Too late' }),
      });
      assert.equal(cancelAfterPickup.status, 409);
      assert.equal((await cancelAfterPickup.json()).error.code, 'INVALID_STATUS_TRANSITION');

      // Verify donation status moved to collected & allocation moved to in_transit
      const finalDon = await Donation.findById(donation.id).lean();
      const finalAlloc = await Allocation.findById(allocation.id).lean();
      assert.equal(finalDon.status, 'collected');
      assert.equal(finalAlloc.status, 'in_transit');

      const auditActions = await AuditLog.find({ entityId: job.id }).distinct('action');
      assert.ok(auditActions.includes('pickup_job.created'));
      assert.ok(auditActions.includes('pickup_job.claimed'));
      assert.ok(auditActions.includes('pickup_job.released'));
      assert.ok(auditActions.includes('pickup_job.assigned'));
      assert.ok(auditActions.includes('pickup_job.picked_up'));
    });
  }
);
