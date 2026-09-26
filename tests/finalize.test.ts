import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { openDatabase } from "../server/db";
import { beginRide, createRide, finalizeRide, finalizeRideAsDriver, findSession, getRide, initializeCoreSchema, joinRide, pairRide, recordGpsReadiness } from "../server/core";

const readinessFix = () => ({ latitude: -33.87, longitude: 151.21, recordedAt: new Date().toISOString() });
import { publicActivity } from "../server/public-activity";
import { recordLocation } from "../server/location";

function harness() {
  const directory = mkdtempSync(path.join(os.tmpdir(), "corridor-finalize-"));
  const db = openDatabase(path.join(directory, "test.db"));
  initializeCoreSchema(db);
  return {
    db,
    close() {
      db.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

function token(qrUrl: string) {
  return new URL(qrUrl).searchParams.get("token") as string;
}

function activeRide(h: ReturnType<typeof harness>) {
  const created = createRide(h.db, null, "https://corridor.example");
  const rider = findSession(h.db, created.sessionToken);
  assert.ok(rider);
  const joined = joinRide(h.db, created.ride.publicId, token(created.ride.qrUrl ?? ""), "https://corridor.example");
  pairRide(h.db, created.ride.publicId, rider, joined.pairingCode);
  const driver = findSession(h.db, joined.sessionToken);
  assert.ok(driver);
  recordGpsReadiness(h.db, created.ride.publicId, rider, "READY", 5, new Date(), readinessFix());
  recordGpsReadiness(h.db, created.ride.publicId, driver, "READY", 5, new Date(), readinessFix());
  beginRide(h.db, created.ride.publicId, driver);
  return { publicId: created.ride.publicId, rider, driver };
}

test("finalizes a ride once, calculates fare, and keeps PayID private to the rider", () => {
  const h = harness();
  try {
    const ride = activeRide(h);
    recordLocation(h.db, ride.publicId, ride.rider, {
      clientSampleId: "finalize-1",
      latitude: -33.8688,
      longitude: 151.2093,
      accuracyMeters: 5,
      recordedAt: new Date().toISOString(),
    });
    const completed = finalizeRide(h.db, ride.publicId, ride.rider, "0412 345 678", "PAYID", new Date(Date.now() + 5 * 60 * 1000));
    assert.equal(completed.status, "COMPLETED");
    assert.equal(completed.driverPayId, "0412 345 678");
    assert.equal(completed.settlementMethod, "PAYID");
    assert.ok(completed.fareCents != null);
    assert.ok(completed.durationSeconds >= 0);
    assert.equal(getRide(h.db, ride.publicId, ride.driver).driverPayId, null);

    const repeated = finalizeRide(h.db, ride.publicId, ride.rider, "0412 345 678");
    assert.equal(repeated.status, "COMPLETED");
    assert.equal(repeated.driverPayId, "0412 345 678");
  } finally {
    h.close();
  }
});

test("finalizes a cash ride without requiring a PayID", () => {
  const h = harness();
  try {
    const ride = activeRide(h);
    const completed = finalizeRide(h.db, ride.publicId, ride.rider, "", "CASH");
    assert.equal(completed.status, "COMPLETED");
    assert.equal(completed.driverPayId, null);
    assert.equal(completed.settlementMethod, "CASH");
  } finally {
    h.close();
  }
});

test("allows the paired driver to finalize an active ride without a payment handoff", () => {
  const h = harness();
  try {
    const ride = activeRide(h);
    const completed = finalizeRideAsDriver(h.db, ride.publicId, ride.driver, new Date(Date.now() + 5 * 60 * 1000));
    assert.equal(completed.status, "COMPLETED");
    assert.equal(completed.driverPayId, null);
    assert.equal(completed.settlementMethod, "NOT_RECORDED");
    assert.ok(completed.fareCents != null);

    const riderView = getRide(h.db, ride.publicId, ride.rider);
    assert.equal(riderView.status, "COMPLETED");
    assert.equal(riderView.driverPayId, null);
  } finally {
    h.close();
  }
});

test("public activity exposes sanitized demo fields, not PayID or exact route points", () => {
  const h = harness();
  try {
    const ride = activeRide(h);
    recordLocation(h.db, ride.publicId, ride.rider, {
      clientSampleId: "public-1",
      latitude: -33.8688,
      longitude: 151.2093,
      accuracyMeters: 5,
      recordedAt: new Date().toISOString(),
    });
    finalizeRide(h.db, ride.publicId, ride.rider, "0412 345 678");
    const [publicRide] = publicActivity(h.db);
    assert.equal(publicRide.publicId, ride.publicId);
    assert.equal(publicRide.status, "COMPLETED");
    assert.equal(typeof publicRide.fareCents, "number");
    assert.ok(publicRide.approximateStart);
    assert.equal("driverPayId" in publicRide, false);
    assert.equal("points" in publicRide, false);
    assert.equal("id" in publicRide, false);
  } finally {
    h.close();
  }
});
