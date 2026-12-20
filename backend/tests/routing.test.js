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
import {
  buildExternalNavigationLinks,
  clearRouteCache,
  fetchDrivingRoute,
  isValidLngLat,
  validateOrsGeoJsonResponse,
} from '../src/services/routingService.js';
import { validateCreateDonationInput } from '../src/validators/donationValidators.js';
import { validateCreateShelterInput } from '../src/validators/shelterValidators.js';

describe('Phase 7 — Routing service unit tests (mocked fetch, zero quota used)', () => {
  it('validates coordinates and rejects [0, 0] Null Island everywhere', () => {
    assert.equal(isValidLngLat([77.209, 28.6139]), true);
    assert.equal(isValidLngLat([0, 0]), false);
    assert.equal(isValidLngLat([181, 10]), false);
    assert.equal(isValidLngLat([10, -95]), false);
    assert.equal(isValidLngLat(['77', '28']), false);
    assert.equal(isValidLngLat(null), false);

    const donBad = validateCreateDonationInput({
      donorName: 'Null Island',
      category: 'blankets',
      quantity: 2,
      condition: 'good',
      fulfillmentPreference: 'pickup',
      pickupAddress: '123 Fake Ave',
      location: { type: 'Point', coordinates: [0, 0] },
    });
    assert.equal(donBad.valid, false);
    assert.ok(donBad.errors.location);

    const shBad = validateCreateShelterInput({
      name: 'Null Shelter',
      address: '123 Fake Ave',
      location: { type: 'Point', coordinates: [0, 0] },
    });
    assert.equal(shBad.valid, false);
    assert.ok(shBad.errors.location);
  });

  it('validates ORS GeoJSON response payloads strictly', () => {
    const validPayload = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: [
              [77.209, 28.6139],
              [77.215, 28.62],
              [77.22, 28.625],
            ],
          },
          properties: {
            summary: { distance: 2150.5, duration: 420.2 },
          },
        },
      ],
    };
    const ok = validateOrsGeoJsonResponse(validPayload);
    assert.equal(ok.valid, true);
    assert.equal(ok.route.distanceMeters, 2150.5);
    assert.equal(ok.route.durationSeconds, 420.2);
    assert.equal(ok.route.geometry.coordinates.length, 3);

    assert.equal(validateOrsGeoJsonResponse({ type: 'FeatureCollection', features: [] }).valid, false);
    assert.equal(
      validateOrsGeoJsonResponse({
        type: 'FeatureCollection',
        features: [{ geometry: { type: 'Point', coordinates: [1, 2] }, properties: { summary: { distance: 1, duration: 1 } } }],
      }).valid,
      false
    );
    assert.equal(
      validateOrsGeoJsonResponse({
        type: 'FeatureCollection',
        features: [
          {
            geometry: { type: 'LineString', coordinates: [[1, 2], [3, 4]] },
            properties: { summary: { distance: -5, duration: 10 } },
          },
        ],
      }).valid,
      false
    );
  });

  it('fetches, validates, and caches driving routes without leaking secrets', async () => {
    clearRouteCache();
    let callCount = 0;
    const secretKey = 'test_secret_ors_key_do_not_leak';
    const mockFetch = async (url, init) => {
      callCount += 1;
      assert.equal(url, 'https://api.openrouteservice.org/v2/directions/driving-car/geojson');
      assert.equal(init.method, 'POST');
      assert.equal(init.headers.Authorization, secretKey);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          type: 'FeatureCollection',
          features: [
            {
              geometry: { type: 'LineString', coordinates: [[77.209, 28.6139], [77.22, 28.625]] },
              properties: { summary: { distance: 1840, duration: 310 } },
            },
          ],
        }),
      };
    };

    const first = await fetchDrivingRoute({
      origin: [77.209, 28.6139],
      destination: [77.22, 28.625],
      apiKey: secretKey,
      fetchImpl: mockFetch,
    });
    assert.equal(first.cached, false);
    assert.equal(first.isEstimate, true);
    assert.equal(first.distanceMeters, 1840);
    assert.equal(callCount, 1);

    const second = await fetchDrivingRoute({
      origin: [77.209, 28.6139],
      destination: [77.22, 28.625],
      apiKey: secretKey,
      fetchImpl: mockFetch,
    });
    assert.equal(second.cached, true);
    assert.equal(callCount, 1);
  });

  it('handles missing key, timeout, rate limit, upstream failure, and missing coordinates honestly', async () => {
    clearRouteCache();
    const secretKey = 'super_secret_token_xyz';

    await assert.rejects(
      () => fetchDrivingRoute({ origin: [0, 0], destination: [77.22, 28.62], apiKey: secretKey }),
      (err) => err.code === 'MISSING_COORDINATES' && err.statusCode === 422
    );

    await assert.rejects(
      () => fetchDrivingRoute({ origin: [77.2, 28.6], destination: [77.22, 28.62], apiKey: '' }),
      (err) => err.code === 'ROUTING_NOT_CONFIGURED' && err.statusCode === 503
    );

    await assert.rejects(
      () =>
        fetchDrivingRoute({
          origin: [77.2, 28.6],
          destination: [77.22, 28.62],
          apiKey: secretKey,
          skipCache: true,
          timeoutMs: 30,
          fetchImpl: (_url, init) =>
            new Promise((_resolve, reject) => {
              init.signal.addEventListener('abort', () => {
                const abortErr = new Error('aborted');
                abortErr.name = 'AbortError';
                reject(abortErr);
              });
            }),
        }),
      (err) => err.code === 'ROUTING_TIMEOUT' && err.statusCode === 504
    );

    await assert.rejects(
      () =>
        fetchDrivingRoute({
          origin: [77.2, 28.6],
          destination: [77.22, 28.62],
          apiKey: secretKey,
          skipCache: true,
          fetchImpl: async () => ({ ok: false, status: 429 }),
        }),
      (err) => err.code === 'ROUTING_RATE_LIMITED' && err.statusCode === 429
    );

    await assert.rejects(
      () =>
        fetchDrivingRoute({
          origin: [77.2, 28.6],
          destination: [77.22, 28.62],
          apiKey: secretKey,
          skipCache: true,
          fetchImpl: async () => {
            throw new Error(`network fail with ${secretKey}`);
          },
        }),
      (err) =>
        err.code === 'ROUTING_UPSTREAM_ERROR' &&
        err.statusCode === 502 &&
        !err.message.includes(secretKey)
    );
  });

  it('builds safe external navigation links only from valid coordinates', () => {
    const empty = buildExternalNavigationLinks({ origin: [0, 0], destination: null });
    assert.equal(empty.routeOsm, null);
    assert.equal(empty.destinationGoogleMaps, null);

    const links = buildExternalNavigationLinks({
      origin: [77.209, 28.6139],
      destination: [77.22, 28.625],
    });
    assert.ok(links.routeOsm.includes('openstreetmap.org/directions'));
    assert.ok(links.routeGoogleMaps.includes('google.com/maps/dir'));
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
  'Phase 7 — Map & routing authorization integration (isolated test DB)',
  {
    skip: !testMongoUri
      ? 'Set TEST_MONGODB_URI pointing to a *_test database to run live MongoDB integration tests.'
      : !isSafeTestDb
        ? 'Refusing to run integration tests against a non-*_test database URI.'
        : false,
  },
  () => {
    const ids = {
      users: [],
      donations: [],
      shelters: [],
      requests: [],
      allocations: [],
      profiles: [],
      jobs: [],
      deliveries: [],
    };
    let server;
    let baseUrl;

    before(async () => {
      await mongoose.connect(testMongoUri, { serverSelectionTimeoutMS: 5000 });
      server = http.createServer(app);
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      baseUrl = `http://127.0.0.1:${server.address().port}`;
    });

    after(async () => {
      await AuditLog.deleteMany({ actor: { $in: ids.users } });
      await Delivery.deleteMany({ _id: { $in: ids.deliveries } });
      await PickupJob.deleteMany({ _id: { $in: ids.jobs } });
      await VolunteerProfile.deleteMany({ _id: { $in: ids.profiles } });
      await Allocation.deleteMany({ _id: { $in: ids.allocations } });
      await ShelterRequest.deleteMany({ _id: { $in: ids.requests } });
      await Shelter.deleteMany({ _id: { $in: ids.shelters } });
      await Donation.deleteMany({ _id: { $in: ids.donations } });
      await Session.deleteMany({ user: { $in: ids.users } });
      await User.deleteMany({ _id: { $in: ids.users } });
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
      ids.users.push(body.user.id);
      if (role !== 'donor') await User.findByIdAndUpdate(body.user.id, { role });
      return { body, cookie: extractCookieHeader(res), csrf: body.csrfToken };
    }

    it('enforces strict coordinate privacy, role checks, missing-coord 422, and honest 503', async () => {
      const s = Date.now();
      const donor = await reg('Donor 7', `d7.${s}@example.test`, 'donor');
      const mgr = await reg('Mgr 7', `m7.${s}@example.test`, 'shelter_manager');
      const admin = await reg('Admin 7', `a7.${s}@example.test`, 'admin');
      const vol = await reg('Vol 7', `v7.${s}@example.test`, 'volunteer');
      const otherVol = await reg('OtherVol 7', `ov7.${s}@example.test`, 'volunteer');

      const don = (
        await (
          await fetch(`${baseUrl}/api/donations`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: donor.cookie, 'X-CSRF-Token': donor.csrf },
            body: JSON.stringify({
              donorName: 'Donor 7',
              category: 'blankets',
              quantity: 5,
              condition: 'good',
              fulfillmentPreference: 'pickup',
              pickupAddress: '10 Private Pickup Rd',
              location: { type: 'Point', coordinates: [77.209, 28.6139] },
              locationMeta: { provider: 'manual', verifiedByUser: true },
            }),
          })
        ).json()
      ).donation;
      ids.donations.push(don.id);

      const shelter = (
        await (
          await fetch(`${baseUrl}/api/shelters`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: mgr.cookie, 'X-CSRF-Token': mgr.csrf },
            body: JSON.stringify({
              name: `Shelter 7 ${s}`,
              address: '20 Private Shelter Rd',
            }),
          })
        ).json()
      ).shelter;
      ids.shelters.push(shelter.id);

      await fetch(`${baseUrl}/api/shelters/${shelter.id}/verification`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ verificationStatus: 'verified' }),
      });

      const reqDoc = (
        await (
          await fetch(`${baseUrl}/api/shelter-requests`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: mgr.cookie, 'X-CSRF-Token': mgr.csrf },
            body: JSON.stringify({ category: 'blankets', quantityRequested: 5 }),
          })
        ).json()
      ).request;
      ids.requests.push(reqDoc.id);

      await fetch(`${baseUrl}/api/shelter-requests/${reqDoc.id}/review`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ decision: 'approve' }),
      });

      const prof = (
        await (
          await fetch(`${baseUrl}/api/volunteers/me`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', Cookie: vol.cookie, 'X-CSRF-Token': vol.csrf },
            body: JSON.stringify({ maxItemCapacity: 20, isAvailable: true }),
          })
        ).json()
      ).profile;
      ids.profiles.push(prof.id);

      await fetch(`${baseUrl}/api/volunteers/${prof.id}/verification`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: JSON.stringify({ verificationStatus: 'verified' }),
      });

      const alloc = (
        await (
          await fetch(`${baseUrl}/api/allocations`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
            body: JSON.stringify({
              donationId: don.id,
              shelterRequestId: reqDoc.id,
              quantity: 5,
              fulfillmentMode: 'volunteer_pickup',
            }),
          })
        ).json()
      ).allocation;
      ids.allocations.push(alloc.id);

      const job = (
        await (
          await fetch(`${baseUrl}/api/pickups`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
            body: JSON.stringify({ allocationId: alloc.id, pickupZone: 'Central Zone' }),
          })
        ).json()
      ).pickupJob;
      ids.jobs.push(job.id);

      await fetch(`${baseUrl}/api/pickups/${job.id}/claim`, {
        method: 'POST',
        headers: { Cookie: vol.cookie, 'X-CSRF-Token': vol.csrf },
      });

      const del = (
        await (
          await fetch(`${baseUrl}/api/deliveries`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
            body: JSON.stringify({ allocationId: alloc.id }),
          })
        ).json()
      ).delivery;
      ids.deliveries.push(del.id);

      // Unassigned volunteer blocked from pickup & delivery navigation/route
      assert.equal(
        (await fetch(`${baseUrl}/api/pickups/${job.id}/navigation`, { headers: { Cookie: otherVol.cookie } })).status,
        403
      );
      assert.equal(
        (await fetch(`${baseUrl}/api/deliveries/${del.id}/navigation`, { headers: { Cookie: otherVol.cookie } })).status,
        403
      );
      assert.equal(
        (await fetch(`${baseUrl}/api/deliveries/${del.id}/route`, { headers: { Cookie: otherVol.cookie } })).status,
        403
      );

      // Donor sees own pickup coords only (not shelter destination)
      const donorNav = (await (await fetch(`${baseUrl}/api/deliveries/${del.id}/navigation`, { headers: { Cookie: donor.cookie } })).json()).navigation;
      assert.equal(donorNav.hasPickupCoordinates, true);
      assert.equal(donorNav.hasDestinationCoordinates, false);
      assert.equal(donorNav.destination, null);
      assert.equal((await fetch(`${baseUrl}/api/deliveries/${del.id}/route`, { headers: { Cookie: donor.cookie } })).status, 403);

      // Shelter manager does NOT see donor pickup coords or route
      const mgrNav = (await (await fetch(`${baseUrl}/api/deliveries/${del.id}/navigation`, { headers: { Cookie: mgr.cookie } })).json()).navigation;
      assert.equal(mgrNav.hasPickupCoordinates, false);
      assert.equal(mgrNav.pickup, null);
      assert.equal((await fetch(`${baseUrl}/api/deliveries/${del.id}/route`, { headers: { Cookie: mgr.cookie } })).status, 403);

      // Assigned volunteer gets pickup nav link on active pickup
      const volPickupNav = await fetch(`${baseUrl}/api/pickups/${job.id}/navigation`, { headers: { Cookie: vol.cookie } });
      assert.equal(volPickupNav.status, 200);
      assert.equal((await volPickupNav.json()).navigation.hasPickupCoordinates, true);

      // Missing shelter coordinates -> 422 MISSING_COORDINATES
      const missingRes = await fetch(`${baseUrl}/api/deliveries/${del.id}/route`, { headers: { Cookie: vol.cookie } });
      assert.equal(missingRes.status, 422);
      assert.equal((await missingRes.json()).error.code, 'MISSING_COORDINATES');

      // Add real coordinates to shelter -> route endpoint returns honest 503 when ORS_API_KEY unset
      await Shelter.updateOne(
        { _id: shelter.id },
        { $set: { location: { type: 'Point', coordinates: [77.22, 28.625] } } }
      );
      const unconfiguredRes = await fetch(`${baseUrl}/api/deliveries/${del.id}/route`, { headers: { Cookie: admin.cookie } });
      if (process.env.ORS_API_KEY) {
        assert.ok([200, 429, 502, 504].includes(unconfiguredRes.status));
      } else {
        assert.equal(unconfiguredRes.status, 503);
        assert.equal((await unconfiguredRes.json()).error.code, 'ROUTING_NOT_CONFIGURED');
      }
    });
  }
);
