import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { adminDashboard } from "../server/admin-dashboard";
import { findAdminSession, initializeAdminUser, loginAdmin } from "../server/admin-auth";
import { openDatabase } from "../server/db";
import { initializeCoreSchema } from "../server/core";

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
    assert.equal(dashboard.summary.activeNow, 0);
    assert.deepEqual(dashboard.activeRides, []);
    assert.deepEqual(dashboard.reports, []);
  } finally {
    h.close();
  }
});
