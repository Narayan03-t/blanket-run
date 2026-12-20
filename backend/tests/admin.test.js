import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import mongoose from 'mongoose';
import app from '../src/app.js';
import { AuditLog } from '../src/models/AuditLog.js';
import { Session } from '../src/models/Session.js';
import { Shelter } from '../src/models/Shelter.js';
import { SystemLock } from '../src/models/SystemLock.js';
import { User } from '../src/models/User.js';
import {
  parseAdminAuditQuery,
  parseAdminUsersQuery,
  validateAdminRoleUpdateInput,
  validateAdminUserStatusInput,
} from '../src/validators/adminValidators.js';
import { validateShelterVerificationInput } from '../src/validators/shelterValidators.js';

describe('Phase 8 — Admin validator unit tests', () => {
  it('validates user query, role update, status update, audit query, and shelter rejection reason', () => {
    assert.equal(parseAdminUsersQuery({ page: '0', limit: '99' }).valid, false);
    assert.equal(parseAdminUsersQuery({ role: 'superadmin' }).valid, false);
    assert.equal(parseAdminUsersQuery({ isActive: 'maybe' }).valid, false);
    assert.equal(parseAdminUsersQuery({ role: 'donor', isActive: 'true', limit: '20' }).valid, true);

    assert.equal(validateAdminRoleUpdateInput({ role: 'owner' }).valid, false);
    assert.equal(validateAdminRoleUpdateInput({ role: 'volunteer', reason: 'Verified' }).valid, true);

    assert.equal(validateAdminUserStatusInput({ isActive: 'false' }).valid, false);
    assert.equal(validateAdminUserStatusInput({ isActive: false }).valid, true);

    assert.equal(parseAdminAuditQuery({ actorId: 'bad-id' }).valid, false);
    assert.equal(
      parseAdminAuditQuery({ from: '2026-12-20', to: '2026-12-10' }).valid,
      false
    );
    assert.equal(
      parseAdminAuditQuery({ action: 'shelter.verified', entityType: 'Shelter' }).valid,
      true
    );

    // Shelter rejection requires a reason
    assert.equal(
      validateShelterVerificationInput({ verificationStatus: 'rejected', verificationNotes: '' }).valid,
      false
    );
    assert.equal(
      validateShelterVerificationInput({
        verificationStatus: 'rejected',
        verificationNotes: 'Incomplete address documentation',
      }).valid,
      true
    );
  });
});

function extractCookieHeader(response) {
  const setCookie = response.headers.getSetCookie?.() || [];
  if (setCookie.length === 0) return '';
  return setCookie.map((entry) => entry.split(';')[0]).join('; ');
}

const testMongoUri = (process.env.TEST_MONGODB_URI || '').trim();
const isSafeTestDb = /\/[a-zA-Z0-9_-]*_test(\?|$)/.test(testMongoUri);

describe(
  'Phase 8 — Admin Console API, RBAC, Session Revocation & AuditLog (isolated test DB)',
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
    let server;
    let baseUrl;

    before(async () => {
      await mongoose.connect(testMongoUri, { serverSelectionTimeoutMS: 5000 });
      await Promise.all([User.init(), Session.init(), Shelter.init(), AuditLog.init()]);
      server = http.createServer(app);
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      baseUrl = `http://127.0.0.1:${server.address().port}`;
    });

    after(async () => {
      await AuditLog.deleteMany({
        $or: [
          { actor: { $in: createdUserIds } },
          { entityId: { $in: [...createdUserIds, ...createdShelterIds] } },
        ],
      });
      await Shelter.deleteMany({ _id: { $in: createdShelterIds } });
      await Session.deleteMany({ user: { $in: createdUserIds } });
      await User.deleteMany({ _id: { $in: createdUserIds } });
      await SystemLock.deleteOne({ _id: 'admin_membership' });
      await new Promise((resolve) => server.close(resolve));
      await mongoose.disconnect();
    });

    async function reg(name, email, role = 'donor') {
      const res = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password: 'SecureTest123' }),
      });
      const body = await res.json();
      createdUserIds.push(body.user.id);
      if (role !== 'donor') await User.findByIdAndUpdate(body.user.id, { role });
      return { body, cookie: extractCookieHeader(res), csrf: body.csrfToken };
    }

    it('enforces 401/403, role/status management, self/last-admin guards, shelter rejection reason, and read-only audit log', async () => {
      const s = Date.now();
      const donor = await reg('Donor 8', `d8.${s}@example.test`, 'donor');
      const vol = await reg('Vol 8', `v8.${s}@example.test`, 'volunteer');
      const mgr = await reg('Mgr 8', `m8.${s}@example.test`, 'shelter_manager');
      const admin = await reg('Admin 8', `a8.${s}@example.test`, 'admin');

      // 1. Unauthenticated returns 401 on every admin route
      for (const path of ['/api/admin/overview', '/api/admin/users', '/api/admin/audit-logs']) {
        assert.equal((await fetch(`${baseUrl}${path}`)).status, 401);
      }

      // 2. Non-admin roles receive 403 on every admin route
      for (const acct of [donor, vol, mgr]) {
        assert.equal((await fetch(`${baseUrl}/api/admin/overview`, { headers: { Cookie: acct.cookie } })).status, 403);
        assert.equal((await fetch(`${baseUrl}/api/admin/users`, { headers: { Cookie: acct.cookie } })).status, 403);
        assert.equal((await fetch(`${baseUrl}/api/admin/audit-logs`, { headers: { Cookie: acct.cookie } })).status, 403);
        assert.equal(
          (
            await fetch(`${baseUrl}/api/admin/users/${donor.body.user.id}/role`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json', Cookie: acct.cookie, 'X-CSRF-Token': acct.csrf },
              body: JSON.stringify({ role: 'admin' }),
            })
          ).status,
          403
        );
        assert.equal(
          (
            await fetch(`${baseUrl}/api/admin/users/${donor.body.user.id}/status`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json', Cookie: acct.cookie, 'X-CSRF-Token': acct.csrf },
              body: JSON.stringify({ isActive: false }),
            })
          ).status,
          403
        );
      }

      // 3. Missing CSRF blocked on admin mutations
      assert.equal(
        (
          await fetch(`${baseUrl}/api/admin/users/${donor.body.user.id}/role`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
            body: JSON.stringify({ role: 'volunteer' }),
          })
        ).status,
        403
      );

      // 4. Overview reflects real database state and never leaks secrets
      const ovRes = await fetch(`${baseUrl}/api/admin/overview`, { headers: { Cookie: admin.cookie } });
      assert.equal(ovRes.status, 200);
      const ov = (await ovRes.json()).overview;
      assert.equal(ov.users.total, 4);
      assert.equal(ov.users.byRole.donor, 1);
      assert.equal(ov.users.byRole.volunteer, 1);
      assert.equal(ov.users.byRole.shelter_manager, 1);
      assert.equal(ov.users.byRole.admin, 1);
      assert.ok(ov.generatedAt);

      // 5. User list pagination, search & sensitive-field exclusion
      const usersRes = await fetch(`${baseUrl}/api/admin/users?limit=2&page=1`, {
        headers: { Cookie: admin.cookie },
      });
      assert.equal(usersRes.status, 200);
      const usersBody = await usersRes.json();
      assert.equal(usersBody.users.length, 2);
      assert.equal(usersBody.pagination.total, 4);
      assert.equal(usersBody.pagination.totalPages, 2);
      for (const u of usersBody.users) {
        assert.equal(u.passwordHash, undefined);
        assert.equal(u.csrfToken, undefined);
      }

      // Invalid role / query rejected with 400
      assert.equal(
        (await fetch(`${baseUrl}/api/admin/users?role=root`, { headers: { Cookie: admin.cookie } })).status,
        400
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/api/admin/users/${donor.body.user.id}/role`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
            body: JSON.stringify({ role: 'superadmin' }),
          })
        ).status,
        400
      );

      // 6. Self-demotion & self-deactivation blocked (409)
      const selfDemote = await fetch(`${baseUrl}/api/admin/users/${admin.body.user.id}/role`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ role: 'donor' }),
      });
      assert.equal(selfDemote.status, 409);
      assert.equal((await selfDemote.json()).error.code, 'SELF_DEMOTION_BLOCKED');

      const selfDeact = await fetch(`${baseUrl}/api/admin/users/${admin.body.user.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ isActive: false }),
      });
      assert.equal(selfDeact.status, 409);
      assert.equal((await selfDeact.json()).error.code, 'SELF_DEACTIVATION_BLOCKED');

      // 7. Role change revokes target user's active session & writes AuditLog
      const roleChange = await fetch(`${baseUrl}/api/admin/users/${donor.body.user.id}/role`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ role: 'volunteer', reason: 'Verified background' }),
      });
      assert.equal(roleChange.status, 200);
      const rcBody = await roleChange.json();
      assert.equal(rcBody.user.role, 'volunteer');
      assert.ok(rcBody.sessionsRevoked >= 1);

      // Old donor session is now invalidated immediately
      assert.equal(
        (await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: donor.cookie } })).status,
        401
      );

      // 8. Deactivation revokes session & blocks login while preserving record
      const deactRes = await fetch(`${baseUrl}/api/admin/users/${vol.body.user.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ isActive: false, reason: 'Temporary leave' }),
      });
      assert.equal(deactRes.status, 200);
      assert.equal((await deactRes.json()).user.isActive, false);
      assert.equal(
        (await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: vol.cookie } })).status,
        401
      );

      const reactRes = await fetch(`${baseUrl}/api/admin/users/${vol.body.user.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ isActive: true, reason: 'Returned' }),
      });
      assert.equal(reactRes.status, 200);

      // 9. Shelter rejection requires a reason
      const shelterRes = await fetch(`${baseUrl}/api/shelters`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: mgr.cookie, 'X-CSRF-Token': mgr.csrf },
        body: JSON.stringify({ name: `Pending Shelter ${s}`, address: '55 Review Lane' }),
      });
      const shelter = (await shelterRes.json()).shelter;
      createdShelterIds.push(shelter.id);

      const rejectNoReason = await fetch(`${baseUrl}/api/shelters/${shelter.id}/verification`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ verificationStatus: 'rejected', verificationNotes: '' }),
      });
      assert.equal(rejectNoReason.status, 400);

      const rejectWithReason = await fetch(`${baseUrl}/api/shelters/${shelter.id}/verification`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ verificationStatus: 'rejected', verificationNotes: 'Missing verification document' }),
      });
      assert.equal(rejectWithReason.status, 200);

      // 10. Audit log filtering & immutability (no edit/delete routes exist)
      const auditRes = await fetch(`${baseUrl}/api/admin/audit-logs?action=user.role_changed`, {
        headers: { Cookie: admin.cookie },
      });
      assert.equal(auditRes.status, 200);
      const auditBody = await auditRes.json();
      assert.equal(auditBody.auditLogs.length, 1);
      const logId = auditBody.auditLogs[0].id;
      assert.equal(auditBody.auditLogs[0].entityType, 'User');
      assert.equal(auditBody.auditLogs[0].metadata.nextRole, 'volunteer');

      assert.equal(
        (
          await fetch(`${baseUrl}/api/admin/audit-logs/${logId}`, {
            method: 'DELETE',
            headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
          })
        ).status,
        404
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/api/admin/audit-logs/${logId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
            body: JSON.stringify({ action: 'tampered' }),
          })
        ).status,
        404
      );
    });
  }
);

describe(
  'Phase 9 — Last-admin concurrency safeguard & lock release (isolated test DB)',
  {
    skip: !testMongoUri
      ? 'Set TEST_MONGODB_URI pointing to a *_test database to run live MongoDB integration tests.'
      : !isSafeTestDb
        ? 'Refusing to run integration tests against a non-*_test database URI.'
        : false,
  },
  () => {
    const createdUserIds = [];
    const testLockName = 'phase9_test_lock';
    let server;
    let baseUrl;

    before(async () => {
      await mongoose.connect(testMongoUri, { serverSelectionTimeoutMS: 5000 });
      await Promise.all([User.init(), Session.init(), AuditLog.init(), SystemLock.init()]);
      server = http.createServer(app);
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      baseUrl = `http://127.0.0.1:${server.address().port}`;
    });

    after(async () => {
      await AuditLog.deleteMany({
        $or: [{ actor: { $in: createdUserIds } }, { entityId: { $in: createdUserIds } }],
      });
      await Session.deleteMany({ user: { $in: createdUserIds } });
      await User.deleteMany({ _id: { $in: createdUserIds } });
      await SystemLock.deleteMany({ _id: { $in: ['admin_membership', testLockName] } });
      await new Promise((resolve) => server.close(resolve));
      await mongoose.disconnect();
    });

    async function regAdmin(name, email) {
      const res = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password: 'SecureTest123' }),
      });
      assert.equal(res.status, 201);
      const body = await res.json();
      createdUserIds.push(body.user.id);
      await User.findByIdAndUpdate(body.user.id, { role: 'admin' });
      return { id: body.user.id, cookie: extractCookieHeader(res), csrf: body.csrfToken };
    }

    it('serializes simultaneous admin demotion and deactivation so at least one active admin remains', async () => {
      const s = Date.now();
      const adminA = await regAdmin('Race Admin A', `race.a.${s}@example.test`);
      const adminB = await regAdmin('Race Admin B', `race.b.${s}@example.test`);

      const baselineAdmins = await User.countDocuments({ role: 'admin', isActive: true });
      assert.equal(baselineAdmins, 2);

      // Fire conflicting mutations concurrently: A demotes B, B deactivates A.
      const [resA, resB] = await Promise.all([
        fetch(`${baseUrl}/api/admin/users/${adminB.id}/role`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Cookie: adminA.cookie,
            'X-CSRF-Token': adminA.csrf,
          },
          body: JSON.stringify({ role: 'donor', reason: 'Concurrency test A' }),
        }),
        fetch(`${baseUrl}/api/admin/users/${adminA.id}/status`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Cookie: adminB.cookie,
            'X-CSRF-Token': adminB.csrf,
          },
          body: JSON.stringify({ isActive: false, reason: 'Concurrency test B' }),
        }),
      ]);

      const bodyA = await resA.json();
      const bodyB = await resB.json();
      const statuses = [resA.status, resB.status].sort((a, b) => a - b);

      // Exactly one must succeed (200); the second must be rejected (401 stale actor or 409 last-admin/lock).
      assert.equal(statuses[0], 200);
      assert.ok(
        [401, 403, 409].includes(statuses[1]),
        `Expected rejected concurrent mutation to return 401/403/409, got ${statuses[1]}`
      );

      if (resA.status === 200) {
        assert.ok(
          ['AUTHENTICATION_REQUIRED', 'FORBIDDEN', 'LAST_ADMIN_PROTECTED', 'CONCURRENT_UPDATE'].includes(
            bodyB.error?.code
          ),
          `Unexpected loser error code: ${bodyB.error?.code}`
        );
        assert.equal(await Session.countDocuments({ user: adminB.id }), 0);
      } else {
        assert.ok(
          ['AUTHENTICATION_REQUIRED', 'FORBIDDEN', 'LAST_ADMIN_PROTECTED', 'CONCURRENT_UPDATE'].includes(
            bodyA.error?.code
          ),
          `Unexpected loser error code: ${bodyA.error?.code}`
        );
        assert.equal(await Session.countDocuments({ user: adminA.id }), 0);
      }

      // Invariant: exactly 1 active admin remains.
      const remainingActiveAdmins = await User.countDocuments({ role: 'admin', isActive: true });
      assert.equal(remainingActiveAdmins, 1);

      // Audit log recorded exactly the one winning admin mutation.
      const auditCount = await AuditLog.countDocuments({
        actor: { $in: [adminA.id, adminB.id] },
        action: { $in: ['user.role_changed', 'user.deactivated'] },
      });
      assert.equal(auditCount, 1);

      // SystemLock lease must be cleanly released.
      const lockDoc = await SystemLock.findById('admin_membership');
      assert.ok(lockDoc);
      assert.equal(lockDoc.owner, null);
    });

    it('enforces exclusive SystemLock execution and releases the lease on thrown errors', async () => {
      const { withSystemLock } = await import('../src/services/systemLock.js');
      let active = 0;
      let maxActive = 0;

      await Promise.all(
        [1, 2, 3].map((idx) =>
          withSystemLock(testLockName, async () => {
            active += 1;
            maxActive = Math.max(maxActive, active);
            await new Promise((resolve) => setTimeout(resolve, 40));
            active -= 1;
            return idx;
          })
        )
      );

      assert.equal(maxActive, 1);
      await assert.rejects(
        () =>
          withSystemLock(testLockName, async () => {
            throw new Error('forced failure');
          }),
        /forced failure/
      );

      const lockDoc = await SystemLock.findById(testLockName);
      assert.ok(lockDoc);
      assert.equal(lockDoc.owner, null);
    });
  }
);
