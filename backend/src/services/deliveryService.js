import { Allocation } from '../models/Allocation.js';
import { Delivery } from '../models/Delivery.js';
import { Donation } from '../models/Donation.js';
import { ShelterRequest } from '../models/ShelterRequest.js';
import { reconcileInventoryCounts } from './allocationService.js';

/**
 * Applies confirmed delivered quantities to Donation and ShelterRequest atomically.
 * Marks Donation/ShelterRequest/Allocation fully completed ONLY when their full
 * target quantity has actually been delivered.
 * Uses compensating rollback if a subsequent write fails on standalone MongoDB.
 */
export async function applyDeliveredInventory({
  delivery,
  deliveredQuantity,
  actorId,
  isFullAllocationDelivered,
}) {
  let donationIncremented = false;
  let requestIncremented = false;

  try {
    const updatedDonation = await Donation.findOneAndUpdate(
      {
        _id: delivery.donation,
        $expr: {
          $lte: [
            { $add: [{ $ifNull: ['$fulfilledQuantity', 0] }, deliveredQuantity] },
            '$quantity',
          ],
        },
      },
      {
        $inc: { fulfilledQuantity: deliveredQuantity },
      },
      { returnDocument: 'after' }
    );

    if (!updatedDonation) {
      throw new Error('Failed to increment Donation.fulfilledQuantity within bounds.');
    }
    donationIncremented = true;

    const updatedRequest = await ShelterRequest.findOneAndUpdate(
      {
        _id: delivery.shelterRequest,
        $expr: {
          $lte: [
            { $add: [{ $ifNull: ['$quantityDelivered', 0] }, deliveredQuantity] },
            '$quantityAllocated',
          ],
        },
      },
      {
        $inc: { quantityDelivered: deliveredQuantity },
      },
      { returnDocument: 'after' }
    );

    if (!updatedRequest) {
      throw new Error('Failed to increment ShelterRequest.quantityDelivered within allocated bounds.');
    }
    requestIncremented = true;

    // Transition statuses only after both quantity increments succeed so a partial
    // failure on ShelterRequest cannot leave Donation prematurely marked delivered.
    if ((updatedDonation.fulfilledQuantity || 0) >= updatedDonation.quantity) {
      await Donation.updateOne(
        {
          _id: delivery.donation,
          fulfilledQuantity: { $gte: updatedDonation.quantity },
          status: { $ne: 'delivered' },
        },
        {
          $set: { status: 'delivered' },
          $push: {
            statusHistory: {
              status: 'delivered',
              changedBy: actorId,
              changedAt: new Date(),
              note: 'All donated items confirmed delivered.',
            },
          },
        }
      );
    }

    if ((updatedRequest.quantityDelivered || 0) >= updatedRequest.quantityRequested) {
      await ShelterRequest.updateOne(
        {
          _id: delivery.shelterRequest,
          quantityDelivered: { $gte: updatedRequest.quantityRequested },
          status: { $ne: 'fulfilled' },
        },
        {
          $set: { status: 'fulfilled' },
          $push: {
            statusHistory: {
              status: 'fulfilled',
              changedBy: actorId,
              changedAt: new Date(),
              note: 'Full requested quantity confirmed delivered.',
            },
          },
        }
      );
    }

    // Only mark allocation completed when the full allocation quantity was delivered.
    if (isFullAllocationDelivered) {
      await Allocation.findOneAndUpdate(
        { _id: delivery.allocation, status: { $in: ['active', 'in_transit'] } },
        {
          $set: { status: 'completed' },
          $push: {
            statusHistory: {
              status: 'completed',
              changedBy: actorId,
              changedAt: new Date(),
              note: 'Full allocation quantity delivered and confirmed.',
            },
          },
        },
        { returnDocument: 'after' }
      );
    }

    return { applied: true, donationIncremented, requestIncremented };
  } catch (error) {
    // Best-effort compensation on standalone MongoDB
    if (requestIncremented) {
      await ShelterRequest.updateOne(
        { _id: delivery.shelterRequest, quantityDelivered: { $gte: deliveredQuantity } },
        { $inc: { quantityDelivered: -deliveredQuantity } }
      ).catch(() => {});
    }
    if (donationIncremented) {
      await Donation.updateOne(
        { _id: delivery.donation, fulfilledQuantity: { $gte: deliveredQuantity } },
        { $inc: { fulfilledQuantity: -deliveredQuantity } }
      ).catch(() => {});
    }
    throw error;
  }
}

/**
 * Reconciles both allocations AND confirmed delivery quantities against
 * Donation.fulfilledQuantity and ShelterRequest.quantityDelivered.
 */
export async function reconcileAllInventory() {
  const allocationReport = await reconcileInventoryCounts();

  const [donationDeliveredSums, requestDeliveredSums, donations, requests] = await Promise.all([
    Delivery.aggregate([
      { $match: { inventoryApplied: true } },
      { $group: { _id: '$donation', expectedDelivered: { $sum: '$inventoryAppliedQuantity' } } },
    ]),
    Delivery.aggregate([
      { $match: { inventoryApplied: true } },
      { $group: { _id: '$shelterRequest', expectedDelivered: { $sum: '$inventoryAppliedQuantity' } } },
    ]),
    Donation.find({
      $or: [{ fulfilledQuantity: { $gt: 0 } }, { status: 'delivered' }],
    }).select('_id fulfilledQuantity quantity status'),
    ShelterRequest.find({
      $or: [{ quantityDelivered: { $gt: 0 } }, { status: 'fulfilled' }],
    }).select('_id quantityDelivered quantityRequested status'),
  ]);

  const donExpected = new Map(
    donationDeliveredSums.map((r) => [r._id.toString(), r.expectedDelivered])
  );
  const reqExpected = new Map(
    requestDeliveredSums.map((r) => [r._id.toString(), r.expectedDelivered])
  );

  const donationFulfillmentMismatches = [];
  const seenDon = new Set();
  for (const d of donations) {
    const id = d._id.toString();
    seenDon.add(id);
    const expected = donExpected.get(id) || 0;
    const actual = d.fulfilledQuantity || 0;
    if (expected !== actual) {
      donationFulfillmentMismatches.push({ donationId: id, actualFulfilled: actual, expectedFulfilled: expected });
    }
  }
  for (const [id, expected] of donExpected.entries()) {
    if (!seenDon.has(id) && expected > 0) {
      donationFulfillmentMismatches.push({ donationId: id, actualFulfilled: 0, expectedFulfilled: expected });
    }
  }

  const requestFulfillmentMismatches = [];
  const seenReq = new Set();
  for (const r of requests) {
    const id = r._id.toString();
    seenReq.add(id);
    const expected = reqExpected.get(id) || 0;
    const actual = r.quantityDelivered || 0;
    if (expected !== actual) {
      requestFulfillmentMismatches.push({ requestId: id, actualDelivered: actual, expectedDelivered: expected });
    }
  }
  for (const [id, expected] of reqExpected.entries()) {
    if (!seenReq.has(id) && expected > 0) {
      requestFulfillmentMismatches.push({ requestId: id, actualDelivered: 0, expectedDelivered: expected });
    }
  }

  return {
    inSync:
      allocationReport.inSync &&
      donationFulfillmentMismatches.length === 0 &&
      requestFulfillmentMismatches.length === 0,
    checkedAt: new Date().toISOString(),
    allocations: allocationReport,
    donationFulfillmentMismatches,
    requestFulfillmentMismatches,
  };
}
