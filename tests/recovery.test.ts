import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { openDatabase } from "../server/db";
import { beginRide, createRide, finalizeRide, findSession, getRide, initializeCoreSchema, joinRide, pairRide, recordGpsReadiness } from "../server/core";

const readinessFix = () => ({ latitude: -33.87, longitude: 151.21, recordedAt: new Date().toISOString() });
import { recordLocation } from "../server/location";
import { ACTIVE_ABANDONMENT_MS, expireAbandonedActiveRides, expireRecoveryPrompts, heartbeat, markStartup, promptActiveRides, RECOVERY_WINDOW_MS, resumeRide, interruptRide } from "../server/recovery";

function harness() {
  const directory = mkdtempSync(path.join(os.tmpdir(), "corridor-recovery-"));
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
  return { publicId: created.ride.publicId, rider };
}

test("restart recovery prompts the rider and resumes only after explicit confirmation", () => {
  const h = harness();
  try {
    const ride = activeRide(h);
    const start = new Date();
    heartbeat(h.db, new Date(start.getTime() - 120000));
    const recovery = markStartup(h.db, start);
    assert.equal(recovery.outageDurationMs, 120000);
    assert.equal(promptActiveRides(h.db, start), 1);
    assert.equal(getRide(h.db, ride.publicId, ride.rider).recoveryRequired, true);
    assert.deepEqual(resumeRide(h.db, ride.publicId, ride.rider, new Date(start.getTime() + 1000)), {
      publicId: ride.publicId,
      status: "ACTIVE",
      recoveryRequired: false,
    });
    assert.equal(getRide(h.db, ride.publicId, ride.rider).recoveryRequired, false);
  } finally {
    h.close();
  }
});

test("declining or timing out recovery produces terminal INTERRUPTED without a fare", () => {
  const h = harness();
  try {
    const ride = activeRide(h);
    const start = new Date();
    promptActiveRides(h.db, start);
    assert.throws(() => finalizeRide(h.db, ride.publicId, ride.rider, "0412 345 678", "PAYID", new Date(start.getTime() + 1000)), /RECOVERY_REQUIRED/);
    assert.throws(() => recordLocation(h.db, ride.publicId, ride.rider, {
      clientSampleId: "blocked-during-recovery",
      latitude: -33.8688,
      longitude: 151.2093,
      accuracyMeters: 5,
      recordedAt: start.toISOString(),
    }), /RECOVERY_REQUIRED/);
    assert.deepEqual(interruptRide(h.db, ride.publicId, ride.rider, "RIDER_DECLINED_RESUME", new Date(start.getTime() + 1000)), {
      publicId: ride.publicId,
      status: "INTERRUPTED",
      interruptionReason: "RIDER_DECLINED_RESUME",
    });
    const interrupted = getRide(h.db, ride.publicId, ride.rider);
    assert.equal(interrupted.status, "INTERRUPTED");
    assert.equal(interrupted.fareCents, null);

    const second = activeRide(h);
    const secondStart = new Date();
    promptActiveRides(h.db, secondStart);
    assert.equal(expireRecoveryPrompts(h.db, new Date(secondStart.getTime() + RECOVERY_WINDOW_MS + 1)), 1);
    assert.equal(getRide(h.db, second.publicId, second.rider).status, "INTERRUPTED");
  } finally {
    h.close();
  }
});

test("keeps an active ride through a short outage but expires it after 24 hours without activity", () => {
  const h = harness();
  try {
    const ride = activeRide(h);
    const startedAt = new Date();
    assert.equal(expireAbandonedActiveRides(h.db, new Date(startedAt.getTime() + ACTIVE_ABANDONMENT_MS - 1)), 0);
    assert.equal(getRide(h.db, ride.publicId, ride.rider).status, "ACTIVE");
    assert.equal(expireAbandonedActiveRides(h.db, new Date(startedAt.getTime() + ACTIVE_ABANDONMENT_MS + 1)), 1);
    assert.equal(getRide(h.db, ride.publicId, ride.rider).status, "EXPIRED");
  } finally {
    h.close();
  }
});
