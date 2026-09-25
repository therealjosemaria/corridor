import type { Db, Session } from "./core";

export const RECOVERY_WINDOW_MS = 60 * 1000;
export const ACTIVE_ABANDONMENT_MS = 24 * 60 * 60 * 1000;

function iso(now: Date) {
  return now.toISOString();
}

export function markStartup(db: Db, now = new Date()) {
  const previous = db.prepare("SELECT last_heartbeat_at FROM runtime_state WHERE id = 1").get() as { last_heartbeat_at: string | null } | undefined;
  const previousHeartbeat = previous?.last_heartbeat_at ? new Date(previous.last_heartbeat_at).getTime() : null;
  db.prepare("UPDATE runtime_state SET last_startup_at = ?, last_heartbeat_at = ? WHERE id = 1").run(iso(now), iso(now));
  return { outageDurationMs: previousHeartbeat == null ? null : Math.max(0, now.getTime() - previousHeartbeat) };
}

export function heartbeat(db: Db, now = new Date()) {
  db.prepare("UPDATE runtime_state SET last_heartbeat_at = ? WHERE id = 1").run(iso(now));
}

export function promptActiveRides(db: Db, now = new Date()) {
  const nowValue = iso(now);
  const result = db.prepare(
    `UPDATE rides SET recovery_prompted_at = ?, resumed_at = NULL
     WHERE status = 'ACTIVE' AND (recovery_prompted_at IS NULL OR resumed_at IS NOT NULL)`
  ).run(nowValue);
  return result.changes;
}

export function expireReadyRides(db: Db, now = new Date()) {
  const cutoff = new Date(now.getTime() - 15 * 60 * 1000).toISOString();
  const nowValue = iso(now);
  return db.prepare("UPDATE rides SET status = 'EXPIRED', expired_at = ?, expiry_reason = 'READY_TIMEOUT', last_activity_at = ? WHERE status = 'READY' AND last_activity_at < ?").run(nowValue, nowValue, cutoff).changes;
}

/** An active ride may survive a short reception outage, but not indefinitely. */
export function expireAbandonedActiveRides(db: Db, now = new Date(), windowMs = ACTIVE_ABANDONMENT_MS) {
  const cutoff = new Date(now.getTime() - windowMs).toISOString();
  const nowValue = iso(now);
  return db.prepare(
    `UPDATE rides SET status = 'EXPIRED', expired_at = ?, expiry_reason = 'ABANDONED', last_activity_at = ?
     WHERE status = 'ACTIVE' AND last_activity_at < ?`
  ).run(nowValue, nowValue, cutoff).changes;
}

export function expireRecoveryPrompts(db: Db, now = new Date(), windowMs = RECOVERY_WINDOW_MS) {
  const cutoff = new Date(now.getTime() - windowMs).toISOString();
  const nowValue = iso(now);
  return db.prepare(
    `UPDATE rides SET status = 'INTERRUPTED', interrupted_at = ?, interruption_reason = 'RIDER_RESUME_TIMEOUT', last_activity_at = ?
     WHERE status = 'ACTIVE' AND recovery_prompted_at IS NOT NULL AND resumed_at IS NULL AND recovery_prompted_at < ?`
  ).run(nowValue, nowValue, cutoff).changes;
}

export function resumeRide(db: Db, publicId: string, rider: Session, now = new Date()) {
  if (rider.role !== "RIDER") throw new Error("RIDER_SESSION_REQUIRED");
  const nowValue = iso(now);
  const result = db.prepare(
    `UPDATE rides SET resumed_at = ?, last_activity_at = ?
     WHERE public_id = ? AND rider_session_id = ? AND status = 'ACTIVE' AND recovery_prompted_at IS NOT NULL AND resumed_at IS NULL`
  ).run(nowValue, nowValue, publicId, rider.id);
  if (result.changes !== 1) throw new Error("RECOVERY_NOT_REQUIRED");
  return { publicId, status: "ACTIVE" as const, recoveryRequired: false };
}

export function interruptRide(db: Db, publicId: string, rider: Session, reason: "RIDER_DECLINED_RESUME" | "RIDER_RESUME_TIMEOUT" = "RIDER_DECLINED_RESUME", now = new Date()) {
  if (rider.role !== "RIDER") throw new Error("RIDER_SESSION_REQUIRED");
  const nowValue = iso(now);
  const result = db.prepare(
    `UPDATE rides SET status = 'INTERRUPTED', interrupted_at = ?, interruption_reason = ?, last_activity_at = ?
     WHERE public_id = ? AND rider_session_id = ? AND status = 'ACTIVE' AND recovery_prompted_at IS NOT NULL AND resumed_at IS NULL`
  ).run(nowValue, reason, nowValue, publicId, rider.id);
  if (result.changes !== 1) throw new Error("RECOVERY_NOT_REQUIRED");
  return { publicId, status: "INTERRUPTED" as const, interruptionReason: reason };
}
