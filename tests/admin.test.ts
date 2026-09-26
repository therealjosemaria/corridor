import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { adminDashboard, adminRideTelemetry } from "../server/admin-dashboard";
import { findAdminSession, initializeAdminUser, loginAdmin } from "../server/admin-auth";
import { openDatabase } from "../server/db";
import { beginRide, createRide, findSession, initializeCoreSchema, joinRide, pairRide, recordGpsReadiness } from "../server/core";

const readinessFix = () => ({ latitude: -33.87, longitude: 151.21, recordedAt: new Date().toISOString() });
import { recordDriverLocation, recordLocation } from "../server/location";

function harness() {
  const directory = mkdtempSync(path.join(os.tmpdir(), "corridor-admin-"));
  const db = openDatabase(path.join(directory, "test.db"));
  initializeCoreSchema(db);
  initializeAdminUser(db);
  return { db, close: () => { db.close(); rmSync(directory, { recursive: true, force: true }); } };
}

test("seeds the temporary admin account with a salted password hash and creates a session", () => {
  const h = harness();
  try {
    const stored = h.db.prepare("SELECT username, password_hash FROM admin_users WHERE username = 'admin'").get() as { username: string; password_hash: string };
    assert.equal(stored.username, "admin");
    assert.match(stored.password_hash, /^scrypt\$/);
    assert.doesNotMatch(stored.password_hash, /cayetano/);

    assert.throws(() => loginAdmin(h.db, "admin", "wrong"), /ADMIN_LOGIN_INVALID/);
    const login = loginAdmin(h.db, "admin", "cayetano");
    assert.equal(findAdminSession(h.db, login.sessionToken)?.username, "admin");
  } finally {
    h.close();
  }
});

test("admin dashboard reports active rides privately with current calculated fare", () => {
  const h = harness();
  try {
    const dashboard = adminDashboard(h.db, new Date("2026-09-23T00:00:00.000Z"));
    assert.deepEqual(dashboard.farePolicy, { currency: "AUD", baseFareCents: 500, minimumFareCents: 500, perKilometreCents: 40, perMinuteCents: 10, roundingIncrementCents: 10 });
    assert.equal(dashboard.summary.activeNow, 0);
    assert.deepEqual(dashboard.activeRides, []);
    assert.deepEqual(dashboard.reports, []);
  } finally {
    h.close();
  }
});

test("admin telemetry returns ordered accepted GPS points with movement deltas", () => {
  const h = harness();
  try {
    const created = createRide(h.db, null, "https://corridor.example");
    const rider = findSession(h.db, created.sessionToken);
    assert.ok(rider);
    const joined = joinRide(h.db, created.ride.publicId, new URL(created.ride.qrUrl ?? "").searchParams.get("token") ?? "", "https://corridor.example");
    pairRide(h.db, created.ride.publicId, rider, joined.pairingCode);
    const driver = findSession(h.db, joined.sessionToken);
    assert.ok(driver);
    recordGpsReadiness(h.db, created.ride.publicId, rider, "READY", 5, new Date(), readinessFix());
    recordGpsReadiness(h.db, created.ride.publicId, driver, "READY", 5, new Date(), readinessFix());
    beginRide(h.db, created.ride.publicId, driver);
    recordLocation(h.db, created.ride.publicId, rider, { clientSampleId: "a", latitude: -33.8688, longitude: 151.2093, accuracyMeters: 5, recordedAt: "2026-09-23T00:00:00.000Z" });
    recordLocation(h.db, created.ride.publicId, rider, { clientSampleId: "b", latitude: -33.8688, longitude: 151.2103, accuracyMeters: 5, recordedAt: "2026-09-23T00:00:10.000Z" });
    recordDriverLocation(h.db, created.ride.publicId, driver, { clientSampleId: "driver-a", latitude: -33.8688, longitude: 151.2093, accuracyMeters: 5, recordedAt: "2026-09-23T00:00:05.000Z", source: "INDEXEDDB" });

    const telemetry = adminRideTelemetry(h.db, created.ride.publicId, new Date("2026-09-23T00:00:20.000Z"));
    assert.equal(telemetry.ride.publicId, created.ride.publicId);
    assert.equal(telemetry.points.length, 3);
    assert.deepEqual(telemetry.points.map((point) => point.role), ["RIDER", "DRIVER", "RIDER"]);
    assert.deepEqual(telemetry.points.map((point) => point.source), ["DIRECT", "INDEXEDDB", "DIRECT"]);
    assert.equal(telemetry.points[0].distanceDeltaMeters, 0);
    assert.ok(telemetry.points[2].distanceDeltaMeters > 90);
    assert.ok(telemetry.points[2].cumulativeDistanceMeters > 90);
    assert.deepEqual(telemetry.gpsEvents.map((event) => event.event), ["READINESS_READY", "READINESS_READY"]);
    assert.equal(h.db.prepare("SELECT COUNT(*) AS count FROM ride_gps_events WHERE ride_id = ? AND event = 'LOCATION_ACCEPTED'").get((h.db.prepare("SELECT id FROM rides WHERE public_id = ?").get(created.ride.publicId) as { id: string }).id).count, 0);
  } finally {
    h.close();
  }
});
