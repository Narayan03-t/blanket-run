import { AuditLog } from '../models/AuditLog.js';

/**
 * Records an append-only audit event for privileged actions.
 * Callers must pass only non-sensitive metadata (no passwords, tokens, emails, phones, or addresses).
 */
export async function recordAuditLog({
  actor,
  action,
  entityType,
  entityId,
  metadata = {},
}) {
  if (!actor?._id || !action || !entityType || !entityId) {
    return null;
  }

  return AuditLog.create({
    actor: actor._id,
    actorRole: actor.role || 'unknown',
    action,
    entityType,
    entityId,
    metadata,
  });
}
