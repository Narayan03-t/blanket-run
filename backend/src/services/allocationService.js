import { Allocation } from '../models/Allocation.js';
import { Donation } from '../models/Donation.js';
import { ShelterRequest } from '../models/ShelterRequest.js';

/**
 * Releases reserved donation inventory safely using atomic conditional updates.
 * Reverts donation status back to 'available' only when allocatedQuantity drops to 0.
 */
export async function releaseDonationQuantity({ donationId, quantity }) {
  const decremented = await Donation.findOneAndUpdate(
    {
      _id: donationId,
      allocatedQuantity: { $gte: quantity },
    },
    {
      $inc: { allocatedQuantity: -quantity },
    },
    { returnDocument: 'after' }
  );

  if (!decremented) {
    return { released: false, donation: null };
  }

  if ((decremented.allocatedQuantity || 0) === 0 && decremented.status === 'reserved') {
    await Donation.updateOne(
      { _id: donationId, allocatedQuantity: 0, status: 'reserved' },
      { $set: { status: 'available' } }
    );
  }

  return { released: true, donation: decremented };
}

/**
 * Releases reserved shelter request inventory safely using atomic conditional updates.
 * Reverts status back to 'open' only when quantityAllocated drops to 0.
 */
export async function releaseShelterRequestQuantity({ requestId, quantity }) {
  const decremented = await ShelterRequest.findOneAndUpdate(
    {
      _id: requestId,
      quantityAllocated: { $gte: quantity },
    },
    {
      $inc: { quantityAllocated: -quantity },
    },
    { returnDocument: 'after' }
  );

  if (!decremented) {
    return { released: false, request: null };
  }

  if (
    (decremented.quantityAllocated || 0) === 0 &&
    decremented.status === 'partially_fulfilled'
  ) {
    await ShelterRequest.updateOne(
      { _id: requestId, quantityAllocated: 0, status: 'partially_fulfilled' },
      { $set: { status: 'open' } }
    );
  }

  return { released: true, request: decremented };
}

/**
 * Compensating rollback helper invoked when a multi-document allocation fails partway.
 * Because standalone MongoDB lacks multi-document ACID transactions, callers must run
 * this helper when step 2 (request update) or step 3 (allocation insert) fails.
 */
export async function compensateAllocationReservation({
  donationReserved,
  requestReserved,
  donationId,
  requestId,
  quantity,
}) {
  const results = {
    donationReleased: false,
    requestReleased: false,
  };

  if (requestReserved) {
    const reqRes = await releaseShelterRequestQuantity({ requestId, quantity });
    results.requestReleased = reqRes.released;
  }

  if (donationReserved) {
    const donRes = await releaseDonationQuantity({ donationId, quantity });
    results.donationReleased = donRes.released;
  }

  return results;
}

/**
 * Computes real allocation sums from Allocation records and compares them against
 * Donation.allocatedQuantity and ShelterRequest.quantityAllocated to detect drift.
 */
export async function reconcileInventoryCounts() {
  const activeStatuses = ['active', 'in_transit', 'completed'];

  const [donationAllocSums, requestAllocSums, donations, requests] = await Promise.all([
    Allocation.aggregate([
      { $match: { status: { $in: activeStatuses } } },
      { $group: { _id: '$donation', expectedAllocated: { $sum: '$quantity' } } },
    ]),
    Allocation.aggregate([
      { $match: { status: { $in: activeStatuses } } },
      { $group: { _id: '$shelterRequest', expectedAllocated: { $sum: '$quantity' } } },
    ]),
    Donation.find({
      $or: [{ allocatedQuantity: { $gt: 0 } }, { status: 'reserved' }],
    }).select('_id quantity allocatedQuantity status'),
    ShelterRequest.find({
      $or: [{ quantityAllocated: { $gt: 0 } }, { status: 'partially_fulfilled' }],
    }).select('_id quantityRequested quantityAllocated status'),
  ]);

  const donationExpected = new Map(
    donationAllocSums.map((row) => [row._id.toString(), row.expectedAllocated])
  );
  const requestExpected = new Map(
    requestAllocSums.map((row) => [row._id.toString(), row.expectedAllocated])
  );

  const donationMismatches = [];
  const checkedDonationIds = new Set();

  for (const d of donations) {
    const id = d._id.toString();
    checkedDonationIds.add(id);
    const expected = donationExpected.get(id) || 0;
    const actual = d.allocatedQuantity || 0;
    if (expected !== actual) {
      donationMismatches.push({ donationId: id, actualAllocated: actual, expectedAllocated: expected });
    }
  }
  for (const [id, expected] of donationExpected.entries()) {
    if (!checkedDonationIds.has(id) && expected > 0) {
      donationMismatches.push({ donationId: id, actualAllocated: 0, expectedAllocated: expected });
    }
  }

  const requestMismatches = [];
  const checkedRequestIds = new Set();

  for (const r of requests) {
    const id = r._id.toString();
    checkedRequestIds.add(id);
    const expected = requestExpected.get(id) || 0;
    const actual = r.quantityAllocated || 0;
    if (expected !== actual) {
      requestMismatches.push({ requestId: id, actualAllocated: actual, expectedAllocated: expected });
    }
  }
  for (const [id, expected] of requestExpected.entries()) {
    if (!checkedRequestIds.has(id) && expected > 0) {
      requestMismatches.push({ requestId: id, actualAllocated: 0, expectedAllocated: expected });
    }
  }

  return {
    inSync: donationMismatches.length === 0 && requestMismatches.length === 0,
    checkedAt: new Date().toISOString(),
    donationMismatches,
    requestMismatches,
  };
}
