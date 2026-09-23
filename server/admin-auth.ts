import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { Db } from "./core";

export type AdminSession = { id: string; username: string };

const ADMIN_COOKIE = "corridor_admin_session";
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const DEFAULT_USERNAME = "admin";
const DEFAULT_PASSWORD = "cayetano";
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;

function id() {
  const bytes = randomBytes(16).toString("hex");
  return `${bytes.slice(0, 8)}-${bytes.slice(8, 12)}-${bytes.slice(12, 16)}-${bytes.slice(16, 20)}-${bytes.slice(20)}`;
}

function token() {
  return randomBytes(32).toString("base64url");
}

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function passwordHash(password: string) {
  const salt = randomBytes(16);
  const derived = scryptSync(password, salt, 64, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: 32 * 1024 * 1024 });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

function passwordMatches(password: string, stored: string) {
  const [algorithm, nValue, rValue, pValue, saltValue, hashValue] = stored.split("$");
  if (algorithm !== "scrypt" || !nValue || !rValue || !pValue || !saltValue || !hashValue) return false;
  const expected = Buffer.from(hashValue, "base64url");
  const actual = scryptSync(password, Buffer.from(saltValue, "base64url"), expected.length, {
    N: Number(nValue),
    r: Number(rValue),
    p: Number(pValue),
    maxmem: 32 * 1024 * 1024,
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function nowIso(now = new Date()) {
  return now.toISOString();
}

export function initializeAdminUser(db: Db, now = new Date()) {
  const existing = db.prepare("SELECT 1 FROM admin_users LIMIT 1").get();
  if (existing) return;
  const username = process.env.CORRIDOR_ADMIN_USERNAME ?? DEFAULT_USERNAME;
  const password = process.env.CORRIDOR_ADMIN_PASSWORD ?? DEFAULT_PASSWORD;
  db.prepare("INSERT INTO admin_users (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)").run(id(), username, passwordHash(password), nowIso(now));
}

export function adminSessionCookie(rawToken: string, secure = process.env.NODE_ENV === "production", crossSite = false) {
  const attributes = [`${ADMIN_COOKIE}=${encodeURIComponent(rawToken)}`, "Path=/", "HttpOnly", `SameSite=${crossSite ? "None" : "Lax"}`, "Max-Age=28800"];
  if (secure) attributes.push("Secure");
  return attributes.join("; ");
}

export function clearAdminSessionCookie(secure = process.env.NODE_ENV === "production", crossSite = false) {
  const attributes = [`${ADMIN_COOKIE}=`, "Path=/", "HttpOnly", `SameSite=${crossSite ? "None" : "Lax"}`, "Max-Age=0"];
  if (secure) attributes.push("Secure");
  return attributes.join("; ");
}

export function readAdminSessionCookie(cookieHeader: string | undefined) {
  if (!cookieHeader) return null;
  const pair = cookieHeader.split(";").map((item) => item.trim()).find((item) => item.startsWith(`${ADMIN_COOKIE}=`));
  return pair ? decodeURIComponent(pair.slice(ADMIN_COOKIE.length + 1)) : null;
}

export function loginAdmin(db: Db, username: string, password: string, now = new Date()) {
  const user = db.prepare("SELECT id, username, password_hash FROM admin_users WHERE username = ?").get(username) as { id: string; username: string; password_hash: string } | undefined;
  if (!user || !passwordMatches(password, user.password_hash)) throw new Error("ADMIN_LOGIN_INVALID");
  const rawToken = token();
  const nowValue = nowIso(now);
  const expiresAt = nowIso(new Date(now.getTime() + SESSION_TTL_MS));
  db.prepare("INSERT INTO admin_sessions (id, admin_user_id, token_hash, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)").run(id(), user.id, hash(rawToken), nowValue, nowValue, expiresAt);
  db.prepare("UPDATE admin_users SET last_login_at = ? WHERE id = ?").run(nowValue, user.id);
  return { username: user.username, sessionToken: rawToken, expiresAt };
}

export function findAdminSession(db: Db, rawToken: string | null) {
  if (!rawToken) return null;
  const row = db.prepare(
    `SELECT s.id, u.username
     FROM admin_sessions s JOIN admin_users u ON u.id = s.admin_user_id
     WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ?`
  ).get(hash(rawToken), nowIso()) as AdminSession | undefined;
  if (!row) return null;
  db.prepare("UPDATE admin_sessions SET last_seen_at = ? WHERE id = ?").run(nowIso(), row.id);
  return row;
}

export function logoutAdmin(db: Db, rawToken: string | null, now = new Date()) {
  if (!rawToken) return;
  db.prepare("UPDATE admin_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL").run(nowIso(now), hash(rawToken));
}
