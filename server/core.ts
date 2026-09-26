import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { calculateFare, farePolicy } from "./fare";

export type Db = Database.Database;

export type Role = "RIDER" | "DRIVER";
export type RideStatus = "READY" | "ACTIVE" | "COMPLETED" | "INTERRUPTED" | "EXPIRED";
export type PairingStatus = "UNPAIRED" | "PENDING" | "PAIRED" | "EXPIRED" | "INVALIDATED";
export type PairingAttemptStatus = "ISSUED" | "PENDING_CODE" | "PAIRED" | "EXPIRED" | "INVALIDATED";
export type SettlementMethod = "PAYID" | "CASH" | "OTHER" | "NOT_RECORDED";

export type Session = {
  id: string;
  role: Role;
};

export type RideView = {
  publicId: string;
  status: RideStatus;
  pairingStatus: PairingStatus;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  distanceMeters: number;
  durationSeconds: number;
  fareCents: number | null;
  driverPayId: string | null;
  settlementMethod: SettlementMethod;
  recoveryRequired: boolean;
  interruptionReason: string | null;
  feedbackSubmitted: boolean;
  points: Array<{ latitude: number; longitude: number; accuracyMeters: number | null; speedMps: number | null; recordedAt: string }>;
  riderCanRegenerateQr: boolean;
  qrUrl: string | null;
  pairingExpiresAt: string | null;
  gpsReadiness: { rider: boolean; driver: boolean };
};

export type CreateRideResult = {
  sessionToken: string;
  existing: boolean;
  ride: RideView;
};

export type JoinRideResult = {
  sessionToken: string;
  publicId: string;
  pairingStatus: "PENDING";
  pairingCode: string;
  codeExpiresAt: string;
};

const PUBLIC_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const SESSION_COOKIE = "corridor_session";
const QR_TTL_MS = 5 * 60 * 1000;
const CODE_TTL_MS = 5 * 60 * 1000;
const READY_TTL_MS = 15 * 60 * 1000;
const MAX_PAIRING_ATTEMPTS = 5;
const DRIVER_HANDOFF_TTL_MS = 5 * 60 * 1000;
const MAX_START_PROXIMITY_METERS = 250;

function nowIso(now = new Date()) {
  return now.toISOString();
}

function id() {
  return cryptoRandomUuid();
}

function cryptoRandomUuid() {
  const bytes = randomBytes(16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function opaqueToken() {
  return randomBytes(32).toString("base64url");
}

function hashSecret(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function sameSecret(raw: string, storedHash: string) {
  const actual = Buffer.from(hashSecret(raw), "hex");
  const expected = Buffer.from(storedHash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function publicId(db: Db) {
  for (;;) {
    const suffix = Array.from({ length: 6 }, () => PUBLIC_ALPHABET[randomInt(PUBLIC_ALPHABET.length)]).join("");
    const candidate = `RIDE-${suffix}`;
    const exists = db.prepare("SELECT 1 FROM rides WHERE public_id = ?").get(candidate);
    if (!exists) return candidate;
  }
}

function fourDigitCode() {
  return randomInt(1000, 10000).toString();
}

function expiry(value: string | null | undefined, now = new Date()) {
  return value ? new Date(value).getTime() <= now.getTime() : false;
}

function initializeSchema(db: Db) {
  const schema = readFileSync(path.join(process.cwd(), "server", "schema.sql"), "utf8");
  db.exec(schema);
  const rideColumns = db.prepare("PRAGMA table_info(rides)").all() as Array<{ name: string }>;
  if (!rideColumns.some((column) => column.name === "settlement_method")) {
    db.exec("ALTER TABLE rides ADD COLUMN settlement_method TEXT NOT NULL DEFAULT 'NOT_RECORDED'");
  }
  const driverPointColumns = db.prepare("PRAGMA table_info(driver_ride_points)").all() as Array<{ name: string }>;
  if (driverPointColumns.length > 0 && !driverPointColumns.some((column) => column.name === "distance_delta_meters")) {
    db.exec("ALTER TABLE driver_ride_points ADD COLUMN distance_delta_meters REAL NOT NULL DEFAULT 0");
    db.exec("ALTER TABLE driver_ride_points ADD COLUMN cumulative_distance_meters REAL NOT NULL DEFAULT 0");
  }
  if (driverPointColumns.length > 0 && !driverPointColumns.some((column) => column.name === "source")) {
    db.exec("ALTER TABLE driver_ride_points ADD COLUMN source TEXT NOT NULL DEFAULT 'DIRECT'");
  }
  const riderPointColumns = db.prepare("PRAGMA table_info(ride_points)").all() as Array<{ name: string }>;
  if (riderPointColumns.length > 0 && !riderPointColumns.some((column) => column.name === "source")) {
    db.exec("ALTER TABLE ride_points ADD COLUMN source TEXT NOT NULL DEFAULT 'DIRECT'");
  }
  const readinessColumns = db.prepare("PRAGMA table_info(ride_gps_readiness)").all() as Array<{ name: string }>;
  for (const column of ["latitude REAL", "longitude REAL", "recorded_at TEXT", "received_at TEXT"]) {
    const name = column.split(" ")[0];
    if (readinessColumns.length > 0 && !readinessColumns.some((existing) => existing.name === name)) db.exec(`ALTER TABLE ride_gps_readiness ADD COLUMN ${column}`);
  }
  db.prepare("UPDATE fare_policies SET base_fare_cents = 500, minimum_fare_cents = 500 WHERE id = 'default-trial-aud'").run();
}

export function sessionCookie(token: string, secure = process.env.NODE_ENV === "production", crossSite = false) {
  const attributes = [SESSION_COOKIE + "=" + encodeURIComponent(token), "Path=/", "HttpOnly", `SameSite=${crossSite ? "None" : "Lax"}`, "Max-Age=2592000"];
  if (secure) attributes.push("Secure");
  return attributes.join("; ");
}

export function readSessionCookie(cookieHeader: string | undefined) {
  if (!cookieHeader) return null;
  const pair = cookieHeader.split(";").map((item) => item.trim()).find((item) => item.startsWith(`${SESSION_COOKIE}=`));
  return pair ? decodeURIComponent(pair.slice(SESSION_COOKIE.length + 1)) : null;
}

export function findSession(db: Db, rawToken: string | null): Session | null {
  if (!rawToken) return null;
  const row = db.prepare(
    `SELECT id, role FROM guest_sessions
     WHERE token_hash = ? AND revoked_at IS NULL
       AND (expires_at IS NULL OR expires_at > ?)`
  ).get(hashSecret(rawToken), nowIso()) as { id: string; role: Role } | undefined;
  if (!row) return null;
  db.prepare("UPDATE guest_sessions SET last_seen_at = ? WHERE id = ?").run(nowIso(), row.id);
  return row;
}

function createSession(db: Db, role: Role, now: string) {
  const rawToken = opaqueToken();
  const sessionId = id();
  db.prepare(
    `INSERT INTO guest_sessions (id, token_hash, role, created_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(sessionId, hashSecret(rawToken), role, now, now);
  return { id: sessionId, rawToken };
}

function activeAttempt(db: Db, rideId: string) {
  return db.prepare(
    `SELECT * FROM pairing_attempts
     WHERE ride_id = ? AND status IN ('ISSUED', 'PENDING_CODE')
     ORDER BY qr_issued_at DESC LIMIT 1`
  ).get(rideId) as PairingAttemptRow | undefined;
}

type RideRow = {
  id: string;
  public_id: string;
  status: RideStatus;
  pairing_status: PairingStatus;
  rider_session_id: string;
  driver_session_id: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  distance_meters: number;
  fare_cents: number | null;
  driver_pay_id: string | null;
  settlement_method: SettlementMethod | null;
  duration_seconds: number | null;
  recovery_prompted_at: string | null;
  resumed_at: string | null;
  interruption_reason: string | null;
};

type PairingAttemptRow = {
  id: string;
  ride_id: string;
  driver_session_id: string | null;
  qr_token_hash: string;
  qr_expires_at: string;
  scanned_at: string | null;
  code_hash: string | null;
  code_expires_at: string | null;
  failed_attempts: number;
  status: PairingAttemptStatus;
};

function rideRow(db: Db, publicIdValue: string) {
  return db.prepare("SELECT * FROM rides WHERE public_id = ?").get(publicIdValue) as RideRow | undefined;
}

function viewForRow(db: Db, row: RideRow, rider: boolean, now = new Date()): RideView {
  const attempt = activeAttempt(db, row.id);
  let qrUrl: string | null = null;
  if (rider && row.status === "READY" && attempt?.status === "ISSUED" && !expiry(attempt.qr_expires_at)) {
    qrUrl = `/join/${encodeURIComponent(row.public_id)}?token=${encodeURIComponent("redacted")}`;
  }
  const durationSeconds = row.duration_seconds ?? (row.started_at ? Math.max(0, Math.floor(((row.completed_at ? new Date(row.completed_at) : now).getTime() - new Date(row.started_at).getTime()) / 1000)) : 0);
  const policyRow = db.prepare("SELECT fare_policy_id FROM rides WHERE id = ?").get(row.id) as { fare_policy_id: string };
  const fareCents = row.status === "ACTIVE" ? calculateFare(farePolicy(db, policyRow.fare_policy_id), row.distance_meters, durationSeconds) : row.status === "COMPLETED" ? row.fare_cents : null;
  const riderPoints = db.prepare(
    `SELECT latitude, longitude, accuracy_meters, speed_mps, recorded_at
     FROM ride_points WHERE ride_id = ? ORDER BY recorded_at ASC, id ASC`
  ).all(row.id) as Array<{ latitude: number; longitude: number; accuracy_meters: number | null; speed_mps: number | null; recorded_at: string }>;
  const driverPoints = db.prepare(
    `SELECT latitude, longitude, accuracy_meters, speed_mps, recorded_at
     FROM driver_ride_points WHERE ride_id = ? ORDER BY recorded_at ASC, id ASC`
  ).all(row.id) as Array<{ latitude: number; longitude: number; accuracy_meters: number | null; speed_mps: number | null; recorded_at: string }>;
  const points = riderPoints.length > 0 ? riderPoints : driverPoints;
  const readiness = db.prepare(
    `SELECT role, status, latitude, longitude, recorded_at, received_at, checked_at FROM ride_gps_readiness WHERE ride_id = ?`
  ).all(row.id) as Array<{ role: Role; status: string; latitude: number | null; longitude: number | null; recorded_at: string | null; received_at: string | null; checked_at: string }>;
  const preflightFreshAfter = now.getTime() - 5 * 60 * 1000;
  const hasAcceptedPreflight = (role: Role) => readiness.some((item) => item.role === role && item.status === "READY" && item.latitude != null && item.longitude != null && item.recorded_at != null && item.received_at != null && new Date(item.checked_at).getTime() >= preflightFreshAfter);
  const feedback = db.prepare("SELECT 1 FROM incident_feedback WHERE ride_id = ? LIMIT 1").get(row.id);
  return {
    publicId: row.public_id,
    status: row.status,
    pairingStatus: row.pairing_status,
    createdAt: row.created_at,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    distanceMeters: row.distance_meters,
    durationSeconds,
    fareCents,
    driverPayId: rider ? row.driver_pay_id : null,
    settlementMethod: row.settlement_method ?? "NOT_RECORDED",
    recoveryRequired: row.status === "ACTIVE" && row.recovery_prompted_at != null && row.resumed_at == null,
    interruptionReason: row.interruption_reason,
    feedbackSubmitted: !rider && Boolean(feedback),
    points: rider || row.driver_session_id ? points.map((point) => ({ latitude: point.latitude, longitude: point.longitude, accuracyMeters: point.accuracy_meters, speedMps: point.speed_mps, recordedAt: point.recorded_at })) : [],
    riderCanRegenerateQr: rider && row.status === "READY",
    qrUrl,
    pairingExpiresAt: row.status === "READY" && row.pairing_status === "PENDING" && attempt?.status === "PENDING_CODE" ? attempt.code_expires_at : null,
    gpsReadiness: {
      rider: hasAcceptedPreflight("RIDER"),
      driver: hasAcceptedPreflight("DRIVER"),
    },
  };
}

export type GpsReadinessStatus = "REQUESTED" | "READY" | "DENIED" | "UNAVAILABLE" | "TIMEOUT" | "ERROR";
const MAX_READINESS_ACCURACY_METERS = 100;
type GpsReadinessFix = { latitude: number; longitude: number; recordedAt: string };

export function recordGpsReadiness(db: Db, publicIdValue: string, session: Session, status: GpsReadinessStatus, accuracyMeters: number | null = null, now = new Date(), fix: GpsReadinessFix | null = null) {
  const row = rideRow(db, publicIdValue);
  if (!row) throw new Error("RIDE_NOT_FOUND");
  const ownsRide = session.role === "RIDER" ? row.rider_session_id === session.id : row.driver_session_id === session.id;
  if (!ownsRide) throw new Error("RIDE_ACCESS_DENIED");
  if (row.status !== "READY") throw new Error("GPS_READINESS_NOT_ALLOWED");
  if (accuracyMeters != null && (!Number.isFinite(accuracyMeters) || accuracyMeters < 0 || accuracyMeters > MAX_READINESS_ACCURACY_METERS)) throw new Error("LOCATION_ACCURACY_REJECTED");
  if (status === "READY") {
    if (!fix || !Number.isFinite(fix.latitude) || fix.latitude < -90 || fix.latitude > 90 || !Number.isFinite(fix.longitude) || fix.longitude < -180 || fix.longitude > 180 || Number.isNaN(new Date(fix.recordedAt).getTime())) throw new Error("GPS_PREFLIGHT_REQUIRED");
    if (Math.abs(now.getTime() - new Date(fix.recordedAt).getTime()) > 2 * 60 * 1000) throw new Error("GPS_PREFLIGHT_STALE");
  }
  const checkedAt = nowIso(now);
  const receivedAt = status === "READY" ? checkedAt : null;
  db.transaction(() => {
    db.prepare(
      `INSERT INTO ride_gps_readiness (ride_id, session_id, role, status, accuracy_meters, latitude, longitude, recorded_at, received_at, checked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(ride_id, session_id) DO UPDATE SET status = excluded.status, accuracy_meters = excluded.accuracy_meters, latitude = excluded.latitude, longitude = excluded.longitude, recorded_at = excluded.recorded_at, received_at = excluded.received_at, checked_at = excluded.checked_at`
    ).run(row.id, session.id, session.role, status, accuracyMeters, fix?.latitude ?? null, fix?.longitude ?? null, fix?.recordedAt ?? null, receivedAt, checkedAt);
    db.prepare(`INSERT INTO ride_gps_events (ride_id, role, event, accuracy_meters, created_at) VALUES (?, ?, ?, ?, ?)`).run(row.id, session.role, `READINESS_${status}`, accuracyMeters, checkedAt);
  })();
  console.info(JSON.stringify({ event: "gps_readiness", publicId: publicIdValue, role: session.role, status, accuracyMeters }));
  return { role: session.role, status, checkedAt };
}

function ensureRider(db: Db, session: Session | null, now: string) {
  if (session?.role === "RIDER") return { session, token: null as string | null };
  const created = createSession(db, "RIDER", now);
  return { session: { id: created.id, role: "RIDER" as const }, token: created.rawToken };
}

export function createRide(db: Db, existingRider: Session | null, origin: string, now = new Date()): CreateRideResult {
  const nowValue = nowIso(now);
  const rider = ensureRider(db, existingRider, nowValue);
  const openRide = db.prepare("SELECT * FROM rides WHERE rider_session_id = ? AND status IN ('READY', 'ACTIVE') ORDER BY created_at DESC LIMIT 1").get(rider.session.id) as RideRow | undefined;
  if (openRide) {
    return { sessionToken: rider.token ?? "", existing: true, ride: viewForRow(db, openRide, true, now) };
  }
  const rideId = id();
  const publicIdValue = publicId(db);
  const qrToken = opaqueToken();
  const qrExpiresAt = nowIso(new Date(now.getTime() + QR_TTL_MS));
  const farePolicy = db.prepare("SELECT id FROM fare_policies WHERE active_from <= ? AND (active_to IS NULL OR active_to > ?) ORDER BY active_from DESC LIMIT 1").get(nowValue, nowValue) as { id: string } | undefined;
  if (!farePolicy) throw new Error("NO_FARE_POLICY");

  const transaction = db.transaction(() => {
    db.prepare(
      `INSERT INTO rides (id, public_id, status, pairing_status, rider_session_id, fare_policy_id, created_at, last_activity_at)
       VALUES (?, ?, 'READY', 'UNPAIRED', ?, ?, ?, ?)`
    ).run(rideId, publicIdValue, rider.session.id, farePolicy.id, nowValue, nowValue);
    db.prepare(
      `INSERT INTO pairing_attempts (id, ride_id, qr_token_hash, qr_issued_at, qr_expires_at, status)
       VALUES (?, ?, ?, ?, ?, 'ISSUED')`
    ).run(id(), rideId, hashSecret(qrToken), nowValue, qrExpiresAt);
  });
  transaction();

  const row = rideRow(db, publicIdValue);
  if (!row) throw new Error("RIDE_CREATE_FAILED");
  return {
    sessionToken: rider.token ?? "",
    existing: false,
    ride: {
      ...viewForRow(db, row, true),
      qrUrl: `${origin.replace(/\/$/, "")}/join/${encodeURIComponent(publicIdValue)}?token=${encodeURIComponent(qrToken)}`,
    },
  };
}

export function joinRide(db: Db, publicIdValue: string, rawQrToken: string, origin: string, now = new Date()): JoinRideResult {
  const nowValue = nowIso(now);
  const row = rideRow(db, publicIdValue);
  if (!row || row.status !== "READY") throw new Error("RIDE_NOT_READY");
  const attempt = activeAttempt(db, row.id);
  if (!attempt || attempt.status !== "ISSUED" || expiry(attempt.qr_expires_at, now) || !sameSecret(rawQrToken, attempt.qr_token_hash)) {
    throw new Error("QR_INVALID_OR_EXPIRED");
  }

  const code = fourDigitCode();
  const codeExpiresAt = nowIso(new Date(now.getTime() + CODE_TTL_MS));
  let driver!: { id: string; rawToken: string };
  const transaction = db.transaction(() => {
    driver = createSession(db, "DRIVER", nowValue);
    db.prepare(
      `UPDATE pairing_attempts
       SET driver_session_id = ?, scanned_at = ?, code_hash = ?, code_issued_at = ?, code_expires_at = ?, status = 'PENDING_CODE'
       WHERE id = ? AND status = 'ISSUED'`
    ).run(driver.id, nowValue, hashSecret(code), nowValue, codeExpiresAt, attempt.id);
    const rideUpdate = db.prepare("UPDATE rides SET pairing_status = 'PENDING', last_activity_at = ? WHERE id = ? AND pairing_status = 'UNPAIRED'").run(nowValue, row.id);
    if (rideUpdate.changes !== 1) throw new Error("RIDE_PAIRING_CONFLICT");
  });
  transaction();

  return {
    sessionToken: driver.rawToken,
    publicId: publicIdValue,
    pairingStatus: "PENDING",
    pairingCode: code,
    codeExpiresAt,
  };
}

export function pairRide(db: Db, publicIdValue: string, rider: Session, code: string, now = new Date()) {
  if (rider.role !== "RIDER") throw new Error("RIDER_SESSION_REQUIRED");
  const row = rideRow(db, publicIdValue);
  if (!row || row.rider_session_id !== rider.id) throw new Error("RIDE_ACCESS_DENIED");
  if (row.status !== "READY") throw new Error("RIDE_NOT_READY");
  const attempt = activeAttempt(db, row.id);
  if (!attempt || attempt.status !== "PENDING_CODE" || !attempt.code_hash || !attempt.code_expires_at || expiry(attempt.code_expires_at, now)) {
    throw new Error("PAIRING_CODE_EXPIRED");
  }
  if (!/^\d{4}$/.test(code) || !sameSecret(code, attempt.code_hash)) {
    const failedAttempts = attempt.failed_attempts + 1;
    db.prepare("UPDATE pairing_attempts SET failed_attempts = ?, status = CASE WHEN ? >= ? THEN 'EXPIRED' ELSE status END WHERE id = ?").run(failedAttempts, failedAttempts, MAX_PAIRING_ATTEMPTS, attempt.id);
    if (failedAttempts >= MAX_PAIRING_ATTEMPTS) db.prepare("UPDATE rides SET pairing_status = 'EXPIRED' WHERE id = ?").run(row.id);
    throw new Error("PAIRING_CODE_INVALID");
  }

  const nowValue = nowIso(now);
  db.transaction(() => {
    db.prepare("UPDATE pairing_attempts SET status = 'PAIRED', paired_at = ? WHERE id = ? AND status = 'PENDING_CODE'").run(nowValue, attempt.id);
    db.prepare("UPDATE rides SET pairing_status = 'PAIRED', driver_session_id = ?, last_activity_at = ? WHERE id = ? AND rider_session_id = ?").run(attempt.driver_session_id, nowValue, row.id, rider.id);
  })();
  return { publicId: publicIdValue, pairingStatus: "PAIRED" as const };
}

export function beginRide(db: Db, publicIdValue: string, participant: Session, now = new Date()) {
  const row = rideRow(db, publicIdValue);
  const pending = row ? activeAttempt(db, row.id) : undefined;
  const isRider = participant.role === "RIDER" && row?.rider_session_id === participant.id;
  const isDriver = participant.role === "DRIVER" && (row?.driver_session_id === participant.id || pending?.driver_session_id === participant.id);
  if (!row || (!isRider && !isDriver)) throw new Error("RIDE_ACCESS_DENIED");
  if (row.pairing_status !== "PAIRED") throw new Error("RIDE_NOT_PAIRED");
  const ready = db.prepare(`SELECT role, status, checked_at, latitude, longitude, recorded_at, received_at FROM ride_gps_readiness WHERE ride_id = ?`).all(row.id) as Array<{ role: Role; status: string; checked_at: string; latitude: number | null; longitude: number | null; recorded_at: string | null; received_at: string | null }>;
  const freshAfter = now.getTime() - 5 * 60 * 1000;
  const freshReady = (role: Role) => ready.find((item) => item.role === role && item.status === "READY" && item.latitude != null && item.longitude != null && item.recorded_at != null && item.received_at != null && new Date(item.checked_at).getTime() >= freshAfter);
  const missingRoles = (["RIDER", "DRIVER"] as const).filter((role) => !freshReady(role));
  if (missingRoles.length > 0) throw new Error(`GPS_READINESS_REQUIRED_${missingRoles.join("_")}`);
  const riderReady = freshReady("RIDER")!;
  const driverReady = freshReady("DRIVER")!;
  const radians = Math.PI / 180;
  const latitudeDelta = (driverReady.latitude! - riderReady.latitude!) * radians;
  const longitudeDelta = (driverReady.longitude! - riderReady.longitude!) * radians;
  const a = Math.sin(latitudeDelta / 2) ** 2 + Math.cos(riderReady.latitude! * radians) * Math.cos(driverReady.latitude! * radians) * Math.sin(longitudeDelta / 2) ** 2;
  const separationMeters = 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  if (separationMeters > MAX_START_PROXIMITY_METERS) throw new Error("GPS_PROXIMITY_REQUIRED");
  if (row.status === "ACTIVE") return { publicId: publicIdValue, status: "ACTIVE" as const };
  if (row.status !== "READY") throw new Error("RIDE_NOT_READY");
  const nowValue = nowIso(now);
  const result = db.prepare("UPDATE rides SET status = 'ACTIVE', started_at = ?, last_activity_at = ? WHERE id = ? AND status = 'READY' AND pairing_status = 'PAIRED'").run(nowValue, nowValue, row.id);
  if (result.changes !== 1) throw new Error("RIDE_BEGIN_CONFLICT");
  return { publicId: publicIdValue, status: "ACTIVE" as const, startedAt: nowValue };
}

export function regenerateQr(db: Db, publicIdValue: string, rider: Session, origin: string, now = new Date()) {
  if (rider.role !== "RIDER") throw new Error("RIDER_SESSION_REQUIRED");
  const row = rideRow(db, publicIdValue);
  if (!row || row.rider_session_id !== rider.id) throw new Error("RIDE_ACCESS_DENIED");
  if (row.status !== "READY") throw new Error("QR_REGENERATION_NOT_ALLOWED");
  const token = opaqueToken();
  const nowValue = nowIso(now);
  const expiresAt = nowIso(new Date(now.getTime() + QR_TTL_MS));
  db.transaction(() => {
    db.prepare("UPDATE pairing_attempts SET status = 'INVALIDATED', invalidated_at = ? WHERE ride_id = ? AND status IN ('ISSUED', 'PENDING_CODE')").run(nowValue, row.id);
    db.prepare("INSERT INTO pairing_attempts (id, ride_id, qr_token_hash, qr_issued_at, qr_expires_at, status) VALUES (?, ?, ?, ?, ?, 'ISSUED')").run(id(), row.id, hashSecret(token), nowValue, expiresAt);
    db.prepare("UPDATE rides SET pairing_status = 'UNPAIRED', driver_session_id = NULL, last_activity_at = ? WHERE id = ?").run(nowValue, row.id);
  })();
  return { qrUrl: `${origin.replace(/\/$/, "")}/join/${encodeURIComponent(publicIdValue)}?token=${encodeURIComponent(token)}`, qrExpiresAt: expiresAt };
}

export function createDriverHandoff(db: Db, publicIdValue: string, driver: Session, origin: string, now = new Date()) {
  if (driver.role !== "DRIVER") throw new Error("DRIVER_SESSION_REQUIRED");
  const row = rideRow(db, publicIdValue);
  if (!row || row.driver_session_id !== driver.id) throw new Error("RIDE_ACCESS_DENIED");
  if (row.status !== "READY" || row.pairing_status !== "PAIRED") throw new Error("DRIVER_HANDOFF_NOT_ALLOWED");
  const token = opaqueToken();
  const issuedAt = nowIso(now);
  const expiresAt = nowIso(new Date(now.getTime() + DRIVER_HANDOFF_TTL_MS));
  db.transaction(() => {
    db.prepare("DELETE FROM driver_handoff_tokens WHERE ride_id = ? AND consumed_at IS NULL").run(row.id);
    db.prepare("INSERT INTO driver_handoff_tokens (id, ride_id, source_driver_session_id, token_hash, issued_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)").run(id(), row.id, driver.id, hashSecret(token), issuedAt, expiresAt);
  })();
  return { url: `${origin.replace(/\/$/, "")}/join/${encodeURIComponent(publicIdValue)}?handoff=${encodeURIComponent(token)}`, expiresAt };
}

export function acceptDriverHandoff(db: Db, publicIdValue: string, rawToken: string, now = new Date()) {
  const row = rideRow(db, publicIdValue);
  if (!row || row.status !== "READY" || row.pairing_status !== "PAIRED") throw new Error("DRIVER_HANDOFF_INVALID");
  const handoff = db.prepare("SELECT * FROM driver_handoff_tokens WHERE ride_id = ? AND token_hash = ? AND consumed_at IS NULL").get(row.id, hashSecret(rawToken)) as { id: string; expires_at: string } | undefined;
  if (!handoff || expiry(handoff.expires_at, now)) throw new Error("DRIVER_HANDOFF_INVALID");
  const nowValue = nowIso(now);
  const nextDriver = createSession(db, "DRIVER", nowValue);
  db.transaction(() => {
    db.prepare("UPDATE driver_handoff_tokens SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL").run(nowValue, handoff.id);
    db.prepare("UPDATE rides SET driver_session_id = ?, last_activity_at = ? WHERE id = ? AND status = 'READY'").run(nextDriver.id, nowValue, row.id);
    db.prepare("UPDATE pairing_attempts SET driver_session_id = ? WHERE ride_id = ? AND status = 'PAIRED'").run(nextDriver.id, row.id);
    db.prepare("DELETE FROM ride_gps_readiness WHERE ride_id = ? AND role = 'DRIVER'").run(row.id);
  })();
  return { sessionToken: nextDriver.rawToken, publicId: publicIdValue };
}

export function getRide(db: Db, publicIdValue: string, session: Session | null) {
  const row = rideRow(db, publicIdValue);
  if (!row) throw new Error("RIDE_NOT_FOUND");
  const isRider = session?.role === "RIDER" && session.id === row.rider_session_id;
  const pending = activeAttempt(db, row.id);
  const isDriver = session?.role === "DRIVER" && (session.id === row.driver_session_id || session.id === pending?.driver_session_id);
  if (!isRider && !isDriver) throw new Error("RIDE_ACCESS_DENIED");
  return viewForRow(db, row, isRider, new Date());
}

export function driverActiveRide(db: Db, driver: Session) {
  if (driver.role !== "DRIVER") throw new Error("DRIVER_SESSION_REQUIRED");
  return db.prepare(
    `SELECT r.public_id AS publicId, r.status
     FROM rides r
     WHERE r.status IN ('READY', 'ACTIVE')
       AND (
         r.driver_session_id = ?
         OR EXISTS (
           SELECT 1 FROM pairing_attempts p
           WHERE p.ride_id = r.id
             AND p.driver_session_id = ?
             AND p.status IN ('PENDING_CODE', 'PAIRED')
         )
       )
     ORDER BY r.last_activity_at DESC
     LIMIT 1`
  ).get(driver.id, driver.id) as { publicId: string; status: "READY" | "ACTIVE" } | undefined ?? null;
}

export function finalizeRide(db: Db, publicIdValue: string, rider: Session, driverPayId = "", settlementMethod: SettlementMethod = "NOT_RECORDED", now = new Date()) {
  if (rider.role !== "RIDER") throw new Error("RIDER_SESSION_REQUIRED");
  const payId = driverPayId.trim();
  if (payId && (payId.length > 100 || /[\u0000-\u001f\u007f]/.test(payId))) throw new Error("PAY_ID_INVALID");
  if (!(["PAYID", "CASH", "OTHER", "NOT_RECORDED"] as const).includes(settlementMethod)) throw new Error("SETTLEMENT_METHOD_INVALID");
  const row = rideRow(db, publicIdValue);
  if (!row || row.rider_session_id !== rider.id) throw new Error("RIDE_ACCESS_DENIED");
  if (row.status === "COMPLETED") return viewForRow(db, row, true, now);
  if (row.status !== "ACTIVE") throw new Error("RIDE_NOT_ACTIVE");
  if (row.recovery_prompted_at != null && row.resumed_at == null) throw new Error("RECOVERY_REQUIRED");
  if (!row.started_at) throw new Error("RIDE_NOT_STARTED");
  const nowValue = nowIso(now);
  const durationSeconds = Math.max(0, Math.floor((now.getTime() - new Date(row.started_at).getTime()) / 1000));
  const fareCents = calculateFare(farePolicy(db, (db.prepare("SELECT fare_policy_id FROM rides WHERE id = ?").get(row.id) as { fare_policy_id: string }).fare_policy_id), row.distance_meters, durationSeconds);
  const result = db.prepare(
    `UPDATE rides SET status = 'COMPLETED', completed_at = ?, duration_seconds = ?, fare_cents = ?, driver_pay_id = ?, settlement_method = ?, last_activity_at = ?
     WHERE id = ? AND rider_session_id = ? AND status = 'ACTIVE'`
  ).run(nowValue, durationSeconds, fareCents, payId || null, settlementMethod, nowValue, row.id, rider.id);
  if (result.changes !== 1) throw new Error("RIDE_FINALIZE_CONFLICT");
  const completed = rideRow(db, publicIdValue);
  if (!completed) throw new Error("RIDE_NOT_FOUND");
  return viewForRow(db, completed, true, now);
}

export function finalizeRideAsDriver(db: Db, publicIdValue: string, driver: Session, now = new Date()) {
  if (driver.role !== "DRIVER") throw new Error("DRIVER_SESSION_REQUIRED");
  const row = rideRow(db, publicIdValue);
  if (!row || row.driver_session_id !== driver.id) throw new Error("RIDE_ACCESS_DENIED");
  if (row.status === "COMPLETED") return viewForRow(db, row, false, now);
  if (row.status !== "ACTIVE") throw new Error("RIDE_NOT_ACTIVE");
  if (row.recovery_prompted_at != null && row.resumed_at == null) throw new Error("RECOVERY_REQUIRED");
  if (!row.started_at) throw new Error("RIDE_NOT_STARTED");
  const nowValue = nowIso(now);
  const durationSeconds = Math.max(0, Math.floor((now.getTime() - new Date(row.started_at).getTime()) / 1000));
  const fareCents = calculateFare(farePolicy(db, (db.prepare("SELECT fare_policy_id FROM rides WHERE id = ?").get(row.id) as { fare_policy_id: string }).fare_policy_id), row.distance_meters, durationSeconds);
  const result = db.prepare(
    `UPDATE rides SET status = 'COMPLETED', completed_at = ?, duration_seconds = ?, fare_cents = ?, driver_pay_id = NULL, settlement_method = 'NOT_RECORDED', last_activity_at = ?
     WHERE id = ? AND driver_session_id = ? AND status = 'ACTIVE'`
  ).run(nowValue, durationSeconds, fareCents, nowValue, row.id, driver.id);
  if (result.changes !== 1) throw new Error("RIDE_FINALIZE_CONFLICT");
  const completed = rideRow(db, publicIdValue);
  if (!completed) throw new Error("RIDE_NOT_FOUND");
  return viewForRow(db, completed, false, now);
}

export function riderHistory(db: Db, rider: Session) {
  if (rider.role !== "RIDER") throw new Error("RIDER_SESSION_REQUIRED");
  const rows = db.prepare("SELECT * FROM rides WHERE rider_session_id = ? ORDER BY created_at DESC LIMIT 50").all(rider.id) as RideRow[];
  return rows.map((row) => viewForRow(db, row, true));
}

export function driverHistory(db: Db, driver: Session) {
  if (driver.role !== "DRIVER") throw new Error("DRIVER_SESSION_REQUIRED");
  const rows = db.prepare(
    "SELECT * FROM rides WHERE driver_session_id = ? AND status = 'COMPLETED' ORDER BY completed_at DESC LIMIT 50"
  ).all(driver.id) as RideRow[];
  return rows.map((row) => viewForRow(db, row, false));
}

export function initializeCoreSchema(db: Db) {
  initializeSchema(db);
}

export const constants = { QR_TTL_MS, CODE_TTL_MS, READY_TTL_MS, MAX_PAIRING_ATTEMPTS, DRIVER_HANDOFF_TTL_MS };
