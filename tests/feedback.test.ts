import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { submitIncidentFeedback } from "../server/feedback";
import { openDatabase } from "../server/db";
import { beginRide, createRide, findSession, initializeCoreSchema, joinRide, pairRide, recordGpsReadiness } from "../server/core";

const readinessFix = () => ({ latitude: -33.87, longitude: 151.21, recordedAt: new Date().toISOString() });
import { interruptRide, promptActiveRides } from "../server/recovery";

function harness() {
  const directory = mkdtempSync(path.join(os.tmpdir(), "corridor-feedback-"));
  const db = openDatabase(path.join(directory, "test.db"));
  initializeCoreSchema(db);
  return { db, close: () => { db.close(); rmSync(directory, { recursive: true, force: true }); } };
}

function qrToken(qrUrl: string) {
  return new URL(qrUrl).searchParams.get("token") as string;
}

test("stores one plain-text driver feedback message only after an interrupted ride", () => {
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
    beginRide(h.db, created.ride.publicId, driver);
    promptActiveRides(h.db);
    interruptRide(h.db, created.ride.publicId, rider);

    assert.deepEqual(submitIncidentFeedback(h.db, created.ride.publicId, driver, "GPS stopped; please investigate <script>alert(1)</script>"), { submitted: true, alreadySubmitted: false });
    assert.deepEqual(submitIncidentFeedback(h.db, created.ride.publicId, driver, "A second message"), { submitted: true, alreadySubmitted: true });
    const stored = h.db.prepare("SELECT message FROM incident_feedback").get() as { message: string };
    assert.match(stored.message, /<script>/);
    const count = h.db.prepare("SELECT COUNT(*) AS count FROM incident_feedback").get() as { count: number };
    assert.equal(count.count, 1);
  } finally {
    h.close();
  }
});

test("rejects feedback on a normal active ride and rejects oversized/control content", () => {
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
    beginRide(h.db, created.ride.publicId, driver);
    assert.throws(() => submitIncidentFeedback(h.db, created.ride.publicId, driver, "Not interrupted yet"), /FEEDBACK_NOT_ALLOWED/);
    promptActiveRides(h.db);
    interruptRide(h.db, created.ride.publicId, rider);
    assert.throws(() => submitIncidentFeedback(h.db, created.ride.publicId, driver, "x".repeat(301)), /FEEDBACK_INVALID/);
    assert.throws(() => submitIncidentFeedback(h.db, created.ride.publicId, driver, "bad\u0000message"), /FEEDBACK_INVALID/);
  } finally {
    h.close();
  }
});
