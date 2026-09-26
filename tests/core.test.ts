import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { openDatabase } from "../server/db";
import {
  beginRide,
  acceptDriverHandoff,
  createDriverHandoff,
  createRide,
  driverActiveRide,
  driverHistory,
  finalizeRide,
  findSession,
  getRide,
  initializeCoreSchema,
  joinRide,
  pairRide,
  recordGpsReadiness,
  regenerateQr,
} from "../server/core";
import { expireReadyRides } from "../server/recovery";

function harness() {
  const directory = mkdtempSync(path.join(os.tmpdir(), "corridor-phase2-"));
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

function qrToken(qrUrl: string) {
  return new URL(qrUrl).searchParams.get("token") as string;
}

function readinessFix(now = new Date()) {
  return { latitude: -33.87, longitude: 151.21, recordedAt: now.toISOString() };
}

function readyBoth(db: ReturnType<typeof openDatabase>, publicId: string, rider: NonNullable<ReturnType<typeof findSession>>, driver: NonNullable<ReturnType<typeof findSession>>, now = new Date()) {
  recordGpsReadiness(db, publicId, rider, "READY", 5, now, readinessFix(now));
  recordGpsReadiness(db, publicId, driver, "READY", 5, now, readinessFix(now));
}

test("creates a fresh guest rider, READY ride, and opaque QR URL", () => {
  const h = harness();
  try {
    const first = createRide(h.db, null, "https://corridor.example", new Date("2026-09-23T00:00:00.000Z"));
    const second = createRide(h.db, findSession(h.db, first.sessionToken), "https://corridor.example", new Date("2026-09-23T00:00:01.000Z"));
    const third = createRide(h.db, null, "https://corridor.example", new Date("2026-09-23T00:00:02.000Z"));

    assert.match(first.ride.publicId, /^RIDE-[A-Z0-9]{6}$/);
    assert.equal(first.ride.publicId, second.ride.publicId);
    assert.equal(second.existing, true);
    assert.notEqual(first.ride.publicId, third.ride.publicId);
    assert.equal(first.ride.status, "READY");
    assert.equal(first.ride.pairingStatus, "UNPAIRED");
    assert.match(first.ride.qrUrl ?? "", /^https:\/\/corridor\.example\/join\/RIDE-/);
    assert.ok(qrToken(first.ride.qrUrl ?? "").length >= 32);
    assert.doesNotMatch(first.ride.qrUrl ?? "", /pay|code|phone/i);
  } finally {
    h.close();
  }
});

test("accepts a usable fresh GPS readiness fix while rejecting very imprecise fixes", () => {
  const h = harness();
  try {
    const created = createRide(h.db, null, "https://corridor.example");
    const rider = findSession(h.db, created.sessionToken);
    assert.ok(rider);
    assert.throws(() => recordGpsReadiness(h.db, created.ride.publicId, rider, "READY", 5), /GPS_PREFLIGHT_REQUIRED/);
    assert.equal(recordGpsReadiness(h.db, created.ride.publicId, rider, "READY", 75, new Date(), readinessFix()).status, "READY");
    assert.throws(() => recordGpsReadiness(h.db, created.ride.publicId, rider, "READY", 101, new Date(), readinessFix()), /LOCATION_ACCURACY_REJECTED/);
  } finally {
    h.close();
  }
});

test("consumes QR once, pairs only after rider code confirmation, then permits driver begin", () => {
  const h = harness();
  try {
    const created = createRide(h.db, null, "https://corridor.example", new Date("2026-09-23T00:00:00.000Z"));
    const rider = findSession(h.db, created.sessionToken);
    assert.ok(rider);

    const joined = joinRide(h.db, created.ride.publicId, qrToken(created.ride.qrUrl ?? ""), "https://corridor.example", new Date("2026-09-23T00:00:01.000Z"));
    assert.match(joined.pairingCode, /^\d{4}$/);
    assert.equal(joined.pairingStatus, "PENDING");

    assert.throws(
      () => joinRide(h.db, created.ride.publicId, qrToken(created.ride.qrUrl ?? ""), "https://corridor.example", new Date("2026-09-23T00:00:02.000Z")),
      /QR_INVALID_OR_EXPIRED/,
    );

    const driver = findSession(h.db, joined.sessionToken);
    assert.ok(driver);
    assert.deepEqual(driverActiveRide(h.db, driver), { publicId: created.ride.publicId, status: "READY" });
    assert.equal(getRide(h.db, created.ride.publicId, driver).pairingStatus, "PENDING");
    assert.equal(getRide(h.db, created.ride.publicId, driver).pairingExpiresAt, joined.codeExpiresAt);
    assert.equal(getRide(h.db, created.ride.publicId, rider).pairingExpiresAt, joined.codeExpiresAt);
    assert.throws(() => beginRide(h.db, created.ride.publicId, driver), /RIDE_NOT_PAIRED/);

    assert.deepEqual(pairRide(h.db, created.ride.publicId, rider, joined.pairingCode, new Date("2026-09-23T00:01:00.000Z")), {
      publicId: created.ride.publicId,
      pairingStatus: "PAIRED",
    });
    assert.equal(getRide(h.db, created.ride.publicId, driver).pairingStatus, "PAIRED");
    assert.throws(() => beginRide(h.db, created.ride.publicId, driver, new Date("2026-09-23T00:01:01.000Z")), /GPS_READINESS_REQUIRED/);
    readyBoth(h.db, created.ride.publicId, rider, driver, new Date("2026-09-23T00:01:00.000Z"));
    assert.equal(beginRide(h.db, created.ride.publicId, driver, new Date("2026-09-23T00:01:01.000Z")).status, "ACTIVE");
    assert.deepEqual(driverActiveRide(h.db, driver), { publicId: created.ride.publicId, status: "ACTIVE" });
    assert.equal(getRide(h.db, created.ride.publicId, rider).status, "ACTIVE");
  } finally {
    h.close();
  }
});

test("permits the paired rider to begin after both location checks are ready", () => {
  const h = harness();
  try {
    const created = createRide(h.db, null, "https://corridor.example");
    const rider = findSession(h.db, created.sessionToken);
    assert.ok(rider);
    const joined = joinRide(h.db, created.ride.publicId, qrToken(created.ride.qrUrl ?? ""), "https://corridor.example");
    const driver = findSession(h.db, joined.sessionToken);
    assert.ok(driver);
    pairRide(h.db, created.ride.publicId, rider, joined.pairingCode);
    recordGpsReadiness(h.db, created.ride.publicId, rider, "READY", 5, new Date(), readinessFix());
    recordGpsReadiness(h.db, created.ride.publicId, driver, "READY", 5, new Date(), readinessFix());
    assert.equal(beginRide(h.db, created.ride.publicId, rider).status, "ACTIVE");
  } finally {
    h.close();
  }
});

test("rejects beginning a ride when accepted pre-flight locations are more than 250 m apart", () => {
  const h = harness();
  try {
    const created = createRide(h.db, null, "https://corridor.example");
    const rider = findSession(h.db, created.sessionToken);
    assert.ok(rider);
    const joined = joinRide(h.db, created.ride.publicId, qrToken(created.ride.qrUrl ?? ""), "https://corridor.example");
    const driver = findSession(h.db, joined.sessionToken);
    assert.ok(driver);
    pairRide(h.db, created.ride.publicId, rider, joined.pairingCode);
    recordGpsReadiness(h.db, created.ride.publicId, rider, "READY", 5, new Date(), { latitude: -33.87, longitude: 151.21, recordedAt: new Date().toISOString() });
    recordGpsReadiness(h.db, created.ride.publicId, driver, "READY", 5, new Date(), { latitude: -33.87, longitude: 151.2, recordedAt: new Date().toISOString() });
    assert.throws(() => beginRide(h.db, created.ride.publicId, driver), /GPS_PROXIMITY_REQUIRED/);
  } finally {
    h.close();
  }
});

test("keeps completed driver trips private to the driver guest session", () => {
  const h = harness();
  try {
    const created = createRide(h.db, null, "http://localhost:3000", new Date("2026-09-23T00:00:00.000Z"));
    const rider = findSession(h.db, created.sessionToken);
    assert.ok(rider);
    const joined = joinRide(h.db, created.ride.publicId, created.ride.qrUrl!.split("token=")[1], "http://localhost:3000", new Date("2026-09-23T00:00:01.000Z"));
    const driver = findSession(h.db, joined.sessionToken);
    assert.ok(driver);
    pairRide(h.db, created.ride.publicId, rider, joined.pairingCode, new Date("2026-09-23T00:00:02.000Z"));
    readyBoth(h.db, created.ride.publicId, rider, driver, new Date("2026-09-23T00:00:02.000Z"));
    beginRide(h.db, created.ride.publicId, driver, new Date("2026-09-23T00:00:03.000Z"));
    finalizeRide(h.db, created.ride.publicId, rider, "", "CASH", new Date("2026-09-23T00:05:03.000Z"));
    assert.equal(driverHistory(h.db, driver).length, 1);
    assert.equal(driverHistory(h.db, driver)[0].publicId, created.ride.publicId);
  } finally {
    h.close();
  }
});

test("rejects invalid pairing codes and expires the attempt after five failures", () => {
  const h = harness();
  try {
    const created = createRide(h.db, null, "https://corridor.example");
    const rider = findSession(h.db, created.sessionToken);
    assert.ok(rider);
    const joined = joinRide(h.db, created.ride.publicId, qrToken(created.ride.qrUrl ?? ""), "https://corridor.example");
    for (let i = 0; i < 5; i += 1) {
      assert.throws(() => pairRide(h.db, created.ride.publicId, rider, "0000"), /PAIRING_CODE_INVALID/);
    }
    assert.throws(() => pairRide(h.db, created.ride.publicId, rider, joined.pairingCode), /PAIRING_CODE_EXPIRED/);
    assert.equal(getRide(h.db, created.ride.publicId, rider).pairingStatus, "EXPIRED");
  } finally {
    h.close();
  }
});

test("regenerating the QR invalidates the previous token and pending driver", () => {
  const h = harness();
  try {
    const created = createRide(h.db, null, "https://corridor.example");
    const rider = findSession(h.db, created.sessionToken);
    assert.ok(rider);
    const oldToken = qrToken(created.ride.qrUrl ?? "");
    assert.equal(joinRide(h.db, created.ride.publicId, oldToken, "https://corridor.example").pairingStatus, "PENDING");

    const regenerated = regenerateQr(h.db, created.ride.publicId, rider, "https://corridor.example");
    assert.notEqual(qrToken(regenerated.qrUrl), oldToken);
    assert.throws(() => joinRide(h.db, created.ride.publicId, oldToken, "https://corridor.example"), /QR_INVALID_OR_EXPIRED/);
    assert.equal(getRide(h.db, created.ride.publicId, rider).pairingStatus, "UNPAIRED");
  } finally {
    h.close();
  }
});

test("the rider can reset a paired but unstarted driver and show a new QR", () => {
  const h = harness();
  try {
    const created = createRide(h.db, null, "https://corridor.example");
    const rider = findSession(h.db, created.sessionToken);
    assert.ok(rider);
    const joined = joinRide(h.db, created.ride.publicId, qrToken(created.ride.qrUrl as string), "https://corridor.example");
    const driver = findSession(h.db, joined.sessionToken);
    assert.ok(driver);
    pairRide(h.db, created.ride.publicId, rider, joined.pairingCode);
    const reset = regenerateQr(h.db, created.ride.publicId, rider, "https://corridor.example");
    assert.equal(getRide(h.db, created.ride.publicId, rider).pairingStatus, "UNPAIRED");
    assert.throws(() => getRide(h.db, created.ride.publicId, driver), /RIDE_ACCESS_DENIED/);
    assert.notEqual(qrToken(reset.qrUrl), qrToken(created.ride.qrUrl as string));
  } finally {
    h.close();
  }
});

test("regenerating a QR renews the READY ride timeout", () => {
  const h = harness();
  try {
    const createdAt = new Date("2026-09-23T00:00:00.000Z");
    const created = createRide(h.db, null, "https://corridor.example", createdAt);
    const rider = findSession(h.db, created.sessionToken);
    assert.ok(rider);
    const regeneratedAt = new Date(createdAt.getTime() + 14 * 60 * 1000);
    regenerateQr(h.db, created.ride.publicId, rider, "https://corridor.example", regeneratedAt);
    assert.equal(expireReadyRides(h.db, new Date(createdAt.getTime() + 16 * 60 * 1000)), 0);
    assert.equal(getRide(h.db, created.ride.publicId, rider).status, "READY");
    assert.equal(expireReadyRides(h.db, new Date(regeneratedAt.getTime() + 15 * 60 * 1000 + 1)), 1);
    assert.equal(getRide(h.db, created.ride.publicId, rider).status, "EXPIRED");
  } finally {
    h.close();
  }
});

test("moves a paired driver to a one-time browser-transfer session and clears driver readiness", () => {
  const h = harness();
  try {
    const created = createRide(h.db, null, "https://corridor.example");
    const rider = findSession(h.db, created.sessionToken);
    assert.ok(rider);
    const joined = joinRide(h.db, created.ride.publicId, qrToken(created.ride.qrUrl as string), "https://corridor.example");
    const driver = findSession(h.db, joined.sessionToken);
    assert.ok(driver);
    pairRide(h.db, created.ride.publicId, rider, joined.pairingCode);
    recordGpsReadiness(h.db, created.ride.publicId, rider, "READY", 5, new Date(), readinessFix());
    recordGpsReadiness(h.db, created.ride.publicId, driver, "READY", 5, new Date(), readinessFix());
    const handoff = createDriverHandoff(h.db, created.ride.publicId, driver, "https://corridor.example");
    const token = new URL(handoff.url).searchParams.get("handoff") as string;
    const accepted = acceptDriverHandoff(h.db, created.ride.publicId, token);
    const newDriver = findSession(h.db, accepted.sessionToken);
    assert.ok(newDriver);
    assert.throws(() => getRide(h.db, created.ride.publicId, driver), /RIDE_ACCESS_DENIED/);
    assert.equal(getRide(h.db, created.ride.publicId, newDriver).gpsReadiness.driver, false);
    recordGpsReadiness(h.db, created.ride.publicId, newDriver, "READY", 5, new Date(), readinessFix());
    assert.equal(beginRide(h.db, created.ride.publicId, newDriver).status, "ACTIVE");
    assert.throws(() => acceptDriverHandoff(h.db, created.ride.publicId, token), /DRIVER_HANDOFF_INVALID/);
  } finally {
    h.close();
  }
});
