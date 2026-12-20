import crypto from 'node:crypto';
import { AppError } from '../middleware/errorHandler.js';
import { SystemLock } from '../models/SystemLock.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Acquires a short-lived exclusive lease on a named single-document lock in MongoDB.
 * Safe for standalone MongoDB deployments where multi-document transactions are unavailable.
 *
 * Guarantees at most one concurrent caller executes `fn()` inside the lease window
 * (provided execution completes before `leaseMs`). On process crash, the lease expires
 * automatically after `leaseMs` to avoid permanent deadlock.
 */
export async function withSystemLock(
  lockName,
  fn,
  { leaseMs = 10_000, maxWaitMs = 2_000, retryIntervalMs = 25 } = {}
) {
  const owner = crypto.randomUUID();

  // Ensure the lock document exists safely without overwriting any active lease
  try {
    await SystemLock.updateOne(
      { _id: lockName },
      { $setOnInsert: { owner: null, expiresAt: new Date(0) } },
      { upsert: true }
    );
  } catch (error) {
    if (error.code !== 11000) {
      throw error;
    }
  }

  const deadline = Date.now() + maxWaitMs;
  let acquired = false;

  while (Date.now() <= deadline) {
    const now = new Date();
    const lease = await SystemLock.findOneAndUpdate(
      {
        _id: lockName,
        $or: [{ owner: null }, { expiresAt: { $lte: now } }],
      },
      {
        $set: {
          owner,
          expiresAt: new Date(now.getTime() + leaseMs),
        },
      },
      { returnDocument: 'after' }
    );

    if (lease && lease.owner === owner) {
      acquired = true;
      break;
    }

    const jitter = Math.floor(Math.random() * 15);
    await sleep(retryIntervalMs + jitter);
  }

  if (!acquired) {
    const error = new AppError(
      'Another administrative change is in progress. Please retry.',
      409
    );
    error.code = 'CONCURRENT_UPDATE';
    throw error;
  }

  try {
    return await fn();
  } finally {
    // Only release the lock if this caller still owns it
    await SystemLock.updateOne(
      { _id: lockName, owner },
      { $set: { owner: null, expiresAt: new Date(0) } }
    ).catch(() => {});
  }
}
