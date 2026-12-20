import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import mongoose from 'mongoose';
import app from '../src/app.js';
import { AuditLog } from '../src/models/AuditLog.js';
import { Shelter } from '../src/models/Shelter.js';
import { ShelterRequest } from '../src/models/ShelterRequest.js';
import { Session } from '../src/models/Session.js';
import { User } from '../src/models/User.js';

function extractCookieHeader(response) {
  const setCookie = response.headers.getSetCookie?.() || [];
  if (setCookie.length === 0) return '';
  return setCookie.map((entry) => entry.split(';')[0]).join('; ');
}

const testMongoUri = (process.env.TEST_MONGODB_URI || '').trim();
const isSafeTestDb = /\/[a-zA-Z0-9_-]*_test(\?|$)/.test(testMongoUri);

describe(
  'Shelters, ShelterRequests, RBAC, and AuditLog integration (isolated test DB)',
  {
    skip: !testMongoUri
      ? 'Set TEST_MONGODB_URI pointing to a *_test database to run live MongoDB integration tests.'
      : !isSafeTestDb
        ? 'Refusing to run integration tests against a non-*_test database URI.'
        : false,
  },
  () => {
    const createdUserIds = [];
    const createdShelterIds = [];
    const createdRequestIds = [];
    let integrationServer;
    let integrationUrl;

    before(async () => {
      await mongoose.connect(testMongoUri, { serverSelectionTimeoutMS: 5000 });
      await Promise.all([
        User.init(),
        Session.init(),
        Shelter.init(),
        ShelterRequest.init(),
        AuditLog.init(),
      ]);
      integrationServer = http.createServer(app);
      await new Promise((resolve) => integrationServer.listen(0, '127.0.0.1', resolve));
      integrationUrl = `http://127.0.0.1:${integrationServer.address().port}`;
    });

    after(async () => {
      // Delete ONLY records created by this test suite — never drop databases or collections.
      if (createdUserIds.length > 0 || createdShelterIds.length > 0 || createdRequestIds.length > 0) {
        const entityIds = [...createdShelterIds, ...createdRequestIds];
        await AuditLog.deleteMany({
          $or: [
            ...(createdUserIds.length > 0 ? [{ actor: { $in: createdUserIds } }] : []),
            ...(entityIds.length > 0 ? [{ entityId: { $in: entityIds } }] : []),
          ],
        });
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

    it('enforces shelter verification, manager isolation, approvals, quantity invariants, privacy, and audit logs', async () => {
      const suffix = Date.now();
      const pass = 'SecureTest123';

      // 1. Public signup allows shelter_manager (still blocks admin & volunteer)
      const mgrA = await registerAccount({
        name: 'Manager A',
        email: `mgr.a.${suffix}@example.test`,
        password: pass,
        role: 'shelter_manager',
      });
      assert.equal(mgrA.response.status, 201);
      assert.equal(mgrA.body.user.role, 'shelter_manager');

      const mgrB = await registerAccount({
        name: 'Manager B',
        email: `mgr.b.${suffix}@example.test`,
        password: pass,
      });
      await User.findByIdAndUpdate(mgrB.body.user.id, { role: 'shelter_manager' });

      const donor = await registerAccount({
        name: 'Donor User',
        email: `donor.s.${suffix}@example.test`,
        password: pass,
      });

      const admin = await registerAccount({
        name: 'Admin User',
        email: `admin.s.${suffix}@example.test`,
        password: pass,
      });
      await User.findByIdAndUpdate(admin.body.user.id, { role: 'admin' });

      // 2. Donor cannot create a shelter (403)
      const donorCreateShelter = await fetch(`${integrationUrl}/api/shelters`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: donor.cookie,
          'X-CSRF-Token': donor.body.csrfToken,
        },
        body: JSON.stringify({ name: 'Unauthorized Shelter', address: '123 No Way' }),
      });
      assert.equal(donorCreateShelter.status, 403);

      // 3. Manager A creates shelter (starts pending even if client sends verified)
      const createShelterA = await fetch(`${integrationUrl}/api/shelters`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: mgrA.cookie,
          'X-CSRF-Token': mgrA.body.csrfToken,
        },
        body: JSON.stringify({
          name: `Shelter Alpha ${suffix}`,
          contactEmail: `alpha.${suffix}@example.test`,
          contactPhone: '+91 98111 00001',
          address: '101 Secret Shelter Road',
          operatingHours: '08:00–20:00',
          dropOffInstructions: 'Ring desk bell',
          capacity: 80,
          verificationStatus: 'verified',
          location: { type: 'Point', coordinates: [77.209, 28.6139] },
          locationMeta: { provider: 'manual', verifiedByUser: true },
        }),
      });
      assert.equal(createShelterA.status, 201);
      const shelterA = (await createShelterA.json()).shelter;
      createdShelterIds.push(shelterA.id);
      assert.equal(shelterA.verificationStatus, 'pending');
      assert.equal(shelterA.hasVerifiedLocation, true);

      // 4. Duplicate shelter profile for same manager rejected (409)
      const dupShelter = await fetch(`${integrationUrl}/api/shelters`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: mgrA.cookie,
          'X-CSRF-Token': mgrA.body.csrfToken,
        },
        body: JSON.stringify({ name: 'Second Shelter', address: '202 Another Road' }),
      });
      assert.equal(dupShelter.status, 409);

      // 5. Unverified shelter cannot create requests (403 SHELTER_NOT_VERIFIED)
      const unverifiedReq = await fetch(`${integrationUrl}/api/shelter-requests`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: mgrA.cookie,
          'X-CSRF-Token': mgrA.body.csrfToken,
        },
        body: JSON.stringify({
          category: 'blankets',
          quantityRequested: 20,
          urgency: 'high',
        }),
      });
      assert.equal(unverifiedReq.status, 403);
      assert.equal((await unverifiedReq.json()).error.code, 'SHELTER_NOT_VERIFIED');

      // 6. Manager B cannot view pending Shelter A or edit it (403)
      const bReadA = await fetch(`${integrationUrl}/api/shelters/${shelterA.id}`, {
        headers: { Cookie: mgrB.cookie },
      });
      assert.equal(bReadA.status, 403);

      const bEditA = await fetch(`${integrationUrl}/api/shelters/${shelterA.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: mgrB.cookie,
          'X-CSRF-Token': mgrB.body.csrfToken,
        },
        body: JSON.stringify({ operatingHours: '00:00–01:00' }),
      });
      assert.equal(bEditA.status, 403);

      // Non-admin cannot verify shelter (403)
      const mgrSelfVerify = await fetch(`${integrationUrl}/api/shelters/${shelterA.id}/verification`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: mgrA.cookie,
          'X-CSRF-Token': mgrA.body.csrfToken,
        },
        body: JSON.stringify({ verificationStatus: 'verified' }),
      });
      assert.equal(mgrSelfVerify.status, 403);

      // 7. Admin verifies Shelter A & AuditLog is persisted
      const verifyRes = await fetch(`${integrationUrl}/api/shelters/${shelterA.id}/verification`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
          'X-CSRF-Token': admin.body.csrfToken,
        },
        body: JSON.stringify({ verificationStatus: 'verified', verificationNotes: 'Docs checked' }),
      });
      assert.equal(verifyRes.status, 200);
      assert.equal((await verifyRes.json()).shelter.verificationStatus, 'verified');

      const verifyAudit = await AuditLog.findOne({
        entityId: shelterA.id,
        action: 'shelter.verified',
      }).lean();
      assert.ok(verifyAudit);
      assert.equal(verifyAudit.actorRole, 'admin');

      // Donor sees redacted public shelter (no address/contact/coords)
      const donorListShelters = await fetch(`${integrationUrl}/api/shelters`, {
        headers: { Cookie: donor.cookie },
      });
      const donorShelter = (await donorListShelters.json()).shelters.find((s) => s.id === shelterA.id);
      assert.ok(donorShelter);
      assert.equal(donorShelter.privacyRedacted, true);
      assert.equal(donorShelter.address, undefined);
      assert.equal(donorShelter.contactEmail, undefined);
      assert.equal(donorShelter.contactPhone, undefined);
      assert.equal(donorShelter.location, undefined);

      // 8. Verified shelter submits two requests (invalid qty rejected with 400)
      const badReq = await fetch(`${integrationUrl}/api/shelter-requests`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: mgrA.cookie,
          'X-CSRF-Token': mgrA.body.csrfToken,
        },
        body: JSON.stringify({ category: 'blankets', quantityRequested: 0 }),
      });
      assert.equal(badReq.status, 400);

      const req1Res = await fetch(`${integrationUrl}/api/shelter-requests`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: mgrA.cookie,
          'X-CSRF-Token': mgrA.body.csrfToken,
        },
        body: JSON.stringify({
          category: 'blankets',
          quantityRequested: 30,
          urgency: 'critical',
          notes: `UrgentBlankets-${suffix}`,
        }),
      });
      assert.equal(req1Res.status, 201);
      const req1 = (await req1Res.json()).request;
      createdRequestIds.push(req1.id);
      assert.equal(req1.status, 'pending_approval');

      const req2Res = await fetch(`${integrationUrl}/api/shelter-requests`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: mgrA.cookie,
          'X-CSRF-Token': mgrA.body.csrfToken,
        },
        body: JSON.stringify({
          category: 'jackets',
          quantityRequested: 15,
          urgency: 'high',
          notes: `RejectMe-${suffix}`,
        }),
      });
      assert.equal(req2Res.status, 201);
      const req2 = (await req2Res.json()).request;
      createdRequestIds.push(req2.id);

      // Manager B cannot edit or cancel Manager A's request (403)
      const bEditReq = await fetch(`${integrationUrl}/api/shelter-requests/${req1.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: mgrB.cookie,
          'X-CSRF-Token': mgrB.body.csrfToken,
        },
        body: JSON.stringify({ quantityRequested: 5 }),
      });
      assert.equal(bEditReq.status, 403);

      // Donor cannot view pending request (403) or review it (403)
      const donorPending = await fetch(`${integrationUrl}/api/shelter-requests/${req1.id}`, {
        headers: { Cookie: donor.cookie },
      });
      assert.equal(donorPending.status, 403);

      const donorReview = await fetch(`${integrationUrl}/api/shelter-requests/${req1.id}/review`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: donor.cookie,
          'X-CSRF-Token': donor.body.csrfToken,
        },
        body: JSON.stringify({ decision: 'approve' }),
      });
      assert.equal(donorReview.status, 403);

      // 9. Admin approves req1 and rejects req2 (both audited)
      const approveRes = await fetch(`${integrationUrl}/api/shelter-requests/${req1.id}/review`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
          'X-CSRF-Token': admin.body.csrfToken,
        },
        body: JSON.stringify({ decision: 'approve', note: 'Verified winter shortage' }),
      });
      assert.equal(approveRes.status, 200);
      assert.equal((await approveRes.json()).request.status, 'open');

      // Double-approve / invalid transition rejected (400)
      const doubleApprove = await fetch(`${integrationUrl}/api/shelter-requests/${req1.id}/review`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
          'X-CSRF-Token': admin.body.csrfToken,
        },
        body: JSON.stringify({ decision: 'approve' }),
      });
      assert.equal(doubleApprove.status, 400);

      const rejectRes = await fetch(`${integrationUrl}/api/shelter-requests/${req2.id}/review`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
          'X-CSRF-Token': admin.body.csrfToken,
        },
        body: JSON.stringify({ decision: 'reject', note: 'Duplicate submission' }),
      });
      assert.equal(rejectRes.status, 200);
      assert.equal((await rejectRes.json()).request.status, 'rejected');

      // Donor now sees open req1 (without shelter PII) and does NOT see rejected req2
      const donorListReqs = await fetch(`${integrationUrl}/api/shelter-requests?urgency=critical`, {
        headers: { Cookie: donor.cookie },
      });
      const donorListBody = await donorListReqs.json();
      assert.equal(donorListBody.requests.length, 1);
      assert.equal(donorListBody.requests[0].id, req1.id);
      assert.equal(donorListBody.requests[0].shelter.address, undefined);

      // Verify summary endpoint returns live MongoDB aggregation
      const summaryRes = await fetch(`${integrationUrl}/api/shelter-requests/summary`, {
        headers: { Cookie: mgrA.cookie },
      });
      const summaryBody = (await summaryRes.json()).summary;
      assert.equal(summaryBody.totalRequests, 2);
      assert.equal(summaryBody.openRequests, 1);
      assert.equal(summaryBody.byStatus.rejected, 1);

      // 10. Quantity invariant: cannot lower quantityRequested below quantityAllocated (400)
      await ShelterRequest.updateOne({ _id: req1.id }, { $set: { quantityAllocated: 10 } });
      const lowerQty = await fetch(`${integrationUrl}/api/shelter-requests/${req1.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: mgrA.cookie,
          'X-CSRF-Token': mgrA.body.csrfToken,
        },
        body: JSON.stringify({ quantityRequested: 5 }),
      });
      assert.equal(lowerQty.status, 400);
      assert.equal((await lowerQty.json()).error.code, 'QUANTITY_INVARIANT_VIOLATION');

      // Allocated request cannot be cancelled (409)
      const cancelAllocated = await fetch(`${integrationUrl}/api/shelter-requests/${req1.id}/cancel`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: mgrA.cookie,
          'X-CSRF-Token': mgrA.body.csrfToken,
        },
        body: JSON.stringify({}),
      });
      assert.equal(cancelAllocated.status, 409);

      // Reset allocated back to 0 so manager can cancel cleanly
      await ShelterRequest.updateOne({ _id: req1.id }, { $set: { quantityAllocated: 0 } });
      const cancelOk = await fetch(`${integrationUrl}/api/shelter-requests/${req1.id}/cancel`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: mgrA.cookie,
          'X-CSRF-Token': mgrA.body.csrfToken,
        },
        body: JSON.stringify({ note: 'Resolved locally' }),
      });
      assert.equal(cancelOk.status, 200);
      assert.equal((await cancelOk.json()).request.status, 'cancelled');

      // 11. Material update on verified shelter reverts verificationStatus to pending
      const changeAddr = await fetch(`${integrationUrl}/api/shelters/${shelterA.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: mgrA.cookie,
          'X-CSRF-Token': mgrA.body.csrfToken,
        },
        body: JSON.stringify({ address: '999 Moved Shelter Road' }),
      });
      assert.equal(changeAddr.status, 200);
      const changedBody = await changeAddr.json();
      assert.equal(changedBody.reverificationRequired, true);
      assert.equal(changedBody.shelter.verificationStatus, 'pending');

      const blockedAgain = await fetch(`${integrationUrl}/api/shelter-requests`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: mgrA.cookie,
          'X-CSRF-Token': mgrA.body.csrfToken,
        },
        body: JSON.stringify({ category: 'blankets', quantityRequested: 5 }),
      });
      assert.equal(blockedAgain.status, 403);

      // Confirm AuditLog recorded approve, reject, cancel, and reverification events
      const auditActions = await AuditLog.find({
        entityId: { $in: [shelterA.id, req1.id, req2.id] },
      }).distinct('action');
      assert.ok(auditActions.includes('shelter.verified'));
      assert.ok(auditActions.includes('shelter.reverification_required'));
      assert.ok(auditActions.includes('shelter_request.approved'));
      assert.ok(auditActions.includes('shelter_request.rejected'));
      assert.ok(auditActions.includes('shelter_request.cancelled'));

      // 12. Admin suspends shelter (verify again then suspend)
      await fetch(`${integrationUrl}/api/shelters/${shelterA.id}/verification`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
          'X-CSRF-Token': admin.body.csrfToken,
        },
        body: JSON.stringify({ verificationStatus: 'verified' }),
      });
      const suspendRes = await fetch(`${integrationUrl}/api/shelters/${shelterA.id}/verification`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
          'X-CSRF-Token': admin.body.csrfToken,
        },
        body: JSON.stringify({ verificationStatus: 'suspended', verificationNotes: 'Temp closure' }),
      });
      assert.equal(suspendRes.status, 200);
      assert.equal((await suspendRes.json()).shelter.verificationStatus, 'suspended');
    });

    it('supports self-registered shelter_manager onboarding with pending verification and blocks volunteer/admin escalation', async () => {
      const suffix = Date.now();
      const regMgr = await registerAccount({
        name: 'Self Shelter Mgr',
        email: `self.mgr.${suffix}@example.test`,
        password: 'SecureTest123',
        role: 'shelter_manager',
      });
      assert.equal(regMgr.response.status, 201);
      // Confirm role came directly from public registration (no DB promotion needed)
      assert.equal(regMgr.body.user.role, 'shelter_manager');

      const regVolAttempt = await registerAccount({
        name: 'Self Vol Blocked',
        email: `self.vol.${suffix}@example.test`,
        password: 'SecureTest123',
        role: 'volunteer',
      });
      assert.equal(regVolAttempt.response.status, 201);
      assert.equal(regVolAttempt.body.user.role, 'donor');

      const regAdminAttempt = await registerAccount({
        name: 'Self Admin Blocked',
        email: `self.admin.${suffix}@example.test`,
        password: 'SecureTest123',
        role: 'admin',
      });
      assert.equal(regAdminAttempt.response.status, 201);
      assert.equal(regAdminAttempt.body.user.role, 'donor');

      // New shelter_manager registers shelter profile -> strictly pending
      const createShelterRes = await fetch(`${integrationUrl}/api/shelters`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: regMgr.cookie,
          'X-CSRF-Token': regMgr.body.csrfToken,
        },
        body: JSON.stringify({
          name: `Onboarding Shelter ${suffix}`,
          address: '42 Harbor Way',
          verificationStatus: 'verified', // must be ignored
        }),
      });
      assert.equal(createShelterRes.status, 201);
      const createdShelter = (await createShelterRes.json()).shelter;
      createdShelterIds.push(createdShelter.id);
      assert.equal(createdShelter.verificationStatus, 'pending');

      // Cannot submit requests before admin verification
      const earlyReqRes = await fetch(`${integrationUrl}/api/shelter-requests`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: regMgr.cookie,
          'X-CSRF-Token': regMgr.body.csrfToken,
        },
        body: JSON.stringify({ category: 'blankets', quantityRequested: 50 }),
      });
      assert.equal(earlyReqRes.status, 403);

      // Cannot self-verify or access admin overview
      const selfVerify = await fetch(`${integrationUrl}/api/shelters/${createdShelter.id}/verification`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: regMgr.cookie,
          'X-CSRF-Token': regMgr.body.csrfToken,
        },
        body: JSON.stringify({ verificationStatus: 'verified' }),
      });
      assert.equal(selfVerify.status, 403);

      const adminOverview = await fetch(`${integrationUrl}/api/admin/overview`, {
        headers: { Cookie: regMgr.cookie },
      });
      assert.equal(adminOverview.status, 403);
    });
  }
);
