import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { openDatabase } from "../server/db";
import { beginRide, createRide, findSession, getRide, initializeCoreSchema, joinRide, pairRide, recordGpsReadiness } from "../server/core";

const readinessFix = () => ({ latitude: -33.87, longitude: 151.21, recordedAt: new Date().toISOString() });
import { calculateFare, farePolicy } from "../server/fare";
import { locationLimits, recordDriverLocation, recordLocation } from "../server/location";

function harness() {
  const directory = mkdtempSync(path.join(os.tmpdir(), "corridor-meter-"));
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

test("calculates configurable fare in integer cents and applies the minimum", () => {
  const h = harness();
  try {
    const policy = farePolicy(h.db, "default-trial-aud");
    assert.equal(calculateFare(policy, 0, 24), 500);
    assert.equal(calculateFare(policy, 0, 60), 510);
    assert.equal(calculateFare(policy, 2000, 300), 630);
    assert.equal(calculateFare(policy, 5000, 600), 800);
    assert.equal(calculateFare(policy, 5810, 1140), 920);
  } finally {
    h.close();
  }
});

test("accepts valid GPS points, accumulates distance, and is idempotent", () => {
  const h = harness();
  try {
    const ride = activeRide(h);
    const first = recordLocation(h.db, ride.publicId, ride.rider, {
      clientSampleId: "sample-1",
      latitude: -33.8688,
      longitude: 151.2093,
      accuracyMeters: 5,
      speedMps: 0,
      recordedAt: "2026-09-23T00:00:00.000Z",
    }, new Date("2026-09-23T00:00:01.000Z"));
    const second = recordLocation(h.db, ride.publicId, ride.rider, {
      clientSampleId: "sample-2",
      latitude: -33.8688,
      longitude: 151.2103,
      accuracyMeters: 5,
      speedMps: 10,
      recordedAt: "2026-09-23T00:00:10.000Z",
    }, new Date("2026-09-23T00:00:11.000Z"));

    assert.equal(first.distanceMeters, 0);
    assert.ok(second.distanceMeters > 90 && second.distanceMeters < 120);
    const duplicate = recordLocation(h.db, ride.publicId, ride.rider, {
      clientSampleId: "sample-2",
      latitude: -33.8688,
      longitude: 151.2103,
      accuracyMeters: 5,
      speedMps: 10,
      recordedAt: "2026-09-23T00:00:10.000Z",
    });
    assert.equal(duplicate.duplicate, true);
    assert.equal(duplicate.distanceMeters, second.distanceMeters);
  } finally {
    h.close();
  }
});

test("uses the driver trace when rider GPS is absent without double-counting both phones", () => {
  const h = harness();
  try {
    const ride = activeRide(h);
    recordDriverLocation(h.db, ride.publicId, ride.driver, {
      clientSampleId: "driver-1", latitude: -33.8688, longitude: 151.2093, accuracyMeters: 5, recordedAt: "2026-09-23T00:00:00.000Z",
    }, new Date("2026-09-23T00:00:01.000Z"));
    const second = recordDriverLocation(h.db, ride.publicId, ride.driver, {
      clientSampleId: "driver-2", latitude: -33.8688, longitude: 151.2103, accuracyMeters: 5, recordedAt: "2026-09-23T00:00:10.000Z",
    }, new Date("2026-09-23T00:00:11.000Z"));
    assert.ok(second.distanceMeters > 90 && second.distanceMeters < 120);
    assert.ok(getRide(h.db, ride.publicId, ride.rider).distanceMeters > 90);
  } finally {
    h.close();
  }
});

test("rejects poor accuracy and physically impossible jumps", () => {
  const h = harness();
  try {
    const ride = activeRide(h);
    assert.throws(() => recordLocation(h.db, ride.publicId, ride.rider, {
      clientSampleId: "bad-accuracy",
      latitude: -33.8688,
      longitude: 151.2093,
      accuracyMeters: locationLimits.MAX_ACCURACY_METERS + 1,
      recordedAt: "2026-09-23T00:00:00.000Z",
    }), /LOCATION_ACCURACY_REJECTED/);

    recordLocation(h.db, ride.publicId, ride.rider, {
      clientSampleId: "good-1",
      latitude: -33.8688,
      longitude: 151.2093,
      accuracyMeters: 5,
      recordedAt: "2026-09-23T00:00:00.000Z",
    });
    assert.throws(() => recordLocation(h.db, ride.publicId, ride.rider, {
      clientSampleId: "impossible-jump",
      latitude: -33.8788,
      longitude: 151.2093,
      accuracyMeters: 5,
      recordedAt: "2026-09-23T00:00:01.000Z",
    }), /LOCATION_JUMP_REJECTED/);
  } finally {
    h.close();
  }
});
