import http from "node:http";
import { URL } from "node:url";
import db from "./db";
import { adminDashboard, adminRideTelemetry } from "./admin-dashboard";
import { adminSessionCookie, clearAdminSessionCookie, findAdminSession, initializeAdminUser, loginAdmin, logoutAdmin, readAdminSessionCookie } from "./admin-auth";
import {
  beginRide,
  acceptDriverHandoff,
  createDriverHandoff,
  createRide,
  driverActiveRide,
  finalizeRideAsDriver,
  driverHistory,
  finalizeRide,
  findSession,
  getRide,
  initializeCoreSchema,
  joinRide,
  pairRide,
  readSessionCookie,
  recordGpsReadiness,
  regenerateQr,
  sessionCookie,
  riderHistory,
} from "./core";
import type { SettlementMethod } from "./core";
import { recordDriverLocation, recordLocation } from "./location";
import { submitIncidentFeedback } from "./feedback";
import { publicActivity } from "./public-activity";
import { expireAbandonedActiveRides, expireReadyRides, expireRecoveryPrompts, heartbeat, interruptRide, markStartup, promptActiveRides, resumeRide } from "./recovery";

const port = Number(process.env.PORT ?? 5000);
const frontendOrigin = process.env.CORRIDOR_FRONTEND_ORIGIN ?? "http://localhost:3000";

initializeCoreSchema(db);
initializeAdminUser(db);
markStartup(db);
promptActiveRides(db);
expireReadyRides(db);
expireAbandonedActiveRides(db);
const recoveryTimer = setInterval(() => {
  heartbeat(db);
  expireRecoveryPrompts(db);
  expireReadyRides(db);
  expireAbandonedActiveRides(db);
}, 10000);

function requestOrigin(req: http.IncomingMessage) {
  return process.env.CORRIDOR_PUBLIC_ORIGIN ?? req.headers.origin ?? frontendOrigin;
}

function requestCookieOptions(req: http.IncomingMessage) {
  const origin = req.headers.origin ?? "";
  const secure = process.env.NODE_ENV === "production" || origin.startsWith("https://");
  const crossSite = secure && origin === process.env.CORRIDOR_PUBLIC_ORIGIN && origin !== frontendOrigin;
  return { secure, crossSite };
}

function writeCors(req: http.IncomingMessage, res: http.ServerResponse) {
  const origin = req.headers.origin;
  if (origin && (origin === frontendOrigin || origin === process.env.CORRIDOR_PUBLIC_ORIGIN)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
}

function readBearerToken(req: http.IncomingMessage) {
  const authorization = req.headers.authorization;
  if (!authorization?.startsWith("Bearer ")) return null;
  const token = authorization.slice("Bearer ".length).trim();
  return token || null;
}

function guestSession(req: http.IncomingMessage) {
  const cookieSession = findSession(db, readSessionCookie(req.headers.cookie));
  return cookieSession ?? findSession(db, readBearerToken(req));
}

function send(res: http.ServerResponse, status: number, body: unknown, cookie?: string) {
  if (cookie) res.setHeader("Set-Cookie", cookie);
  const payload = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(payload);
}

function errorStatus(message: string) {
  if (message === "ADMIN_LOGIN_INVALID") return 401;
  if (message.endsWith("NOT_FOUND")) return 404;
  if (message.includes("ACCESS_DENIED") || message.includes("SESSION_REQUIRED")) return 403;
  if (message.includes("INVALID") || message.includes("EXPIRED") || message.includes("GPS_READINESS") || message.includes("GPS_PROXIMITY")) return 409;
  if (message.includes("LOCATION_")) return 422;
  if (message.includes("NOT_READY") || message.includes("NOT_PAIRED") || message.includes("NOT_ALLOWED")) return 409;
  if (message.includes("NO_FARE_POLICY")) return 503;
  return 400;
}

async function readJson(req: http.IncomingMessage) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 32 * 1024) throw new Error("REQUEST_TOO_LARGE");
    chunks.push(buffer);
  }
  if (chunks.length === 0) return {} as Record<string, unknown>;
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
  } catch {
    throw new Error("INVALID_JSON");
  }
}

function routeParts(url: URL) {
  return url.pathname.split("/").filter(Boolean);
}

async function handler(req: http.IncomingMessage, res: http.ServerResponse) {
  writeCors(req, res);
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  const parts = routeParts(url);

  try {
    if (req.method === "GET" && url.pathname === "/api/health") {
      db.prepare("SELECT 1 AS ok").get();
      send(res, 200, { status: "AVAILABLE", service: "corridor-api" });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/admin/login") {
      const body = await readJson(req);
      if (typeof body.username !== "string" || typeof body.password !== "string") throw new Error("ADMIN_LOGIN_INVALID");
      const result = loginAdmin(db, body.username, body.password);
      const cookie = requestCookieOptions(req);
      send(res, 200, { authenticated: true, username: result.username }, adminSessionCookie(result.sessionToken, cookie.secure, cookie.crossSite));
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/admin/logout") {
      logoutAdmin(db, readAdminSessionCookie(req.headers.cookie));
      const cookie = requestCookieOptions(req);
      send(res, 200, { authenticated: false }, clearAdminSessionCookie(cookie.secure, cookie.crossSite));
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/admin/session") {
      const admin = findAdminSession(db, readAdminSessionCookie(req.headers.cookie));
      send(res, admin ? 200 : 401, admin ? { authenticated: true, username: admin.username } : { authenticated: false });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/admin/dashboard") {
      const admin = findAdminSession(db, readAdminSessionCookie(req.headers.cookie));
      if (!admin) {
        send(res, 401, { error: "ADMIN_LOGIN_REQUIRED" });
        return;
      }
      send(res, 200, adminDashboard(db));
      return;
    }

    if (req.method === "GET" && parts[0] === "api" && parts[1] === "admin" && parts[2] === "rides" && parts[3] && parts[4] === "telemetry" && parts.length === 5) {
      const admin = findAdminSession(db, readAdminSessionCookie(req.headers.cookie));
      if (!admin) {
        send(res, 401, { error: "ADMIN_LOGIN_REQUIRED" });
        return;
      }
      send(res, 200, adminRideTelemetry(db, decodeURIComponent(parts[3])));
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/public/rides") {
      const admin = findAdminSession(db, readAdminSessionCookie(req.headers.cookie));
      if (!admin) {
        send(res, 401, { error: "ADMIN_LOGIN_REQUIRED" });
        return;
      }
      send(res, 200, { rides: publicActivity(db) });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/rides") {
      const session = guestSession(req);
      const result = createRide(db, session, requestOrigin(req));
      const cookie = requestCookieOptions(req);
      send(res, 201, result, result.sessionToken ? sessionCookie(result.sessionToken, cookie.secure, cookie.crossSite) : undefined);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/rides/history") {
      const session = guestSession(req);
      send(res, 200, { rides: session?.role === "RIDER" ? riderHistory(db, session) : [] });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/rides/driver-active") {
      const session = guestSession(req);
      send(res, 200, { ride: session?.role === "DRIVER" ? driverActiveRide(db, session) : null });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/rides/driver-history") {
      const session = guestSession(req);
      send(res, 200, { rides: session?.role === "DRIVER" ? driverHistory(db, session) : [] });
      return;
    }

    if (parts[0] !== "api" || parts[1] !== "rides" || !parts[2]) {
      send(res, 404, { error: "NOT_FOUND" });
      return;
    }

    const publicId = decodeURIComponent(parts[2]);
    const session = guestSession(req);

    if (req.method === "GET" && parts.length === 3) {
      send(res, 200, { ride: getRide(db, publicId, session) });
      return;
    }

    if (req.method === "POST" && parts[3] === "join" && parts.length === 4) {
      const token = url.searchParams.get("token");
      if (!token) throw new Error("QR_INVALID_OR_EXPIRED");
      const result = joinRide(db, publicId, token, requestOrigin(req));
      const cookie = requestCookieOptions(req);
      send(res, 200, result, sessionCookie(result.sessionToken, cookie.secure, cookie.crossSite));
      return;
    }

    if (req.method === "POST" && parts[3] === "pair" && parts.length === 4) {
      const body = await readJson(req);
      if (typeof body.code !== "string") throw new Error("PAIRING_CODE_INVALID");
      send(res, 200, pairRide(db, publicId, session ?? { id: "", role: "DRIVER" }, body.code));
      return;
    }

    if (req.method === "POST" && parts[3] === "regenerate-qr" && parts.length === 4) {
      send(res, 200, regenerateQr(db, publicId, session ?? { id: "", role: "DRIVER" }, requestOrigin(req)));
      return;
    }

    if (req.method === "POST" && parts[3] === "begin" && parts.length === 4) {
      send(res, 200, beginRide(db, publicId, session ?? { id: "", role: "RIDER" }));
      return;
    }

    if (req.method === "POST" && parts[3] === "driver-handoff" && parts.length === 4) {
      send(res, 200, createDriverHandoff(db, publicId, session ?? { id: "", role: "RIDER" }, requestOrigin(req)));
      return;
    }

    if (req.method === "POST" && parts[3] === "driver-handoff" && parts[4] === "accept" && parts.length === 5) {
      const body = await readJson(req);
      if (typeof body.token !== "string") throw new Error("DRIVER_HANDOFF_INVALID");
      const accepted = acceptDriverHandoff(db, publicId, body.token);
      send(res, 200, accepted, sessionCookie(accepted.sessionToken, requestCookieOptions(req).secure, requestCookieOptions(req).crossSite));
      return;
    }

    if (req.method === "POST" && parts[3] === "gps-readiness" && parts.length === 4) {
      const body = await readJson(req);
      const status = body.status;
      if (typeof status !== "string" || !(["REQUESTED", "READY", "DENIED", "UNAVAILABLE", "TIMEOUT", "ERROR"] as const).includes(status as never)) throw new Error("GPS_READINESS_INVALID");
      const fix = status === "READY" ? { latitude: Number(body.latitude), longitude: Number(body.longitude), recordedAt: typeof body.recordedAt === "string" ? body.recordedAt : "" } : null;
      send(res, 200, recordGpsReadiness(db, publicId, session ?? { id: "", role: "RIDER" }, status as Parameters<typeof recordGpsReadiness>[3], body.accuracyMeters == null ? null : Number(body.accuracyMeters), new Date(), fix));
      return;
    }

    if (req.method === "POST" && parts[3] === "location" && parts.length === 4) {
      const body = await readJson(req);
      const input = {
        clientSampleId: typeof body.clientSampleId === "string" ? body.clientSampleId : "",
        latitude: Number(body.latitude),
        longitude: Number(body.longitude),
        accuracyMeters: body.accuracyMeters == null ? null : Number(body.accuracyMeters),
        speedMps: body.speedMps == null ? null : Number(body.speedMps),
        recordedAt: typeof body.recordedAt === "string" ? body.recordedAt : "",
        source: body.source === "INDEXEDDB" ? "INDEXEDDB" as const : "DIRECT" as const,
      };
      const currentSession = session ?? { id: "", role: "DRIVER" as const };
      send(res, 200, currentSession.role === "DRIVER" ? recordDriverLocation(db, publicId, currentSession, input) : recordLocation(db, publicId, currentSession, input));
      return;
    }

    if (req.method === "POST" && parts[3] === "finalize" && parts.length === 4) {
      const body = await readJson(req);
      if (body.driverPayId != null && typeof body.driverPayId !== "string") throw new Error("PAY_ID_INVALID");
      const settlementMethod = body.settlementMethod ?? "NOT_RECORDED";
      if (typeof settlementMethod !== "string" || !(["PAYID", "CASH", "OTHER", "NOT_RECORDED"] as const).includes(settlementMethod as SettlementMethod)) throw new Error("SETTLEMENT_METHOD_INVALID");
      send(res, 200, { ride: finalizeRide(db, publicId, session ?? { id: "", role: "DRIVER" }, body.driverPayId ?? "", settlementMethod as SettlementMethod) });
      return;
    }

    if (req.method === "POST" && parts[3] === "driver-finalize" && parts.length === 4) {
      send(res, 200, { ride: finalizeRideAsDriver(db, publicId, session ?? { id: "", role: "RIDER" }) });
      return;
    }

    if (req.method === "POST" && parts[3] === "resume" && parts.length === 4) {
      send(res, 200, resumeRide(db, publicId, session ?? { id: "", role: "DRIVER" }));
      return;
    }

    if (req.method === "POST" && parts[3] === "interrupt" && parts.length === 4) {
      send(res, 200, interruptRide(db, publicId, session ?? { id: "", role: "DRIVER" }));
      return;
    }

    if (req.method === "POST" && parts[3] === "feedback" && parts.length === 4) {
      const body = await readJson(req);
      if (typeof body.message !== "string") throw new Error("FEEDBACK_INVALID");
      send(res, 200, submitIncidentFeedback(db, publicId, session ?? { id: "", role: "RIDER" }, body.message));
      return;
    }

    send(res, 404, { error: "NOT_FOUND" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "REQUEST_FAILED";
    send(res, errorStatus(message), { error: message });
  }
}

const server = http.createServer((req, res) => {
  void handler(req, res);
});

server.listen(port, "0.0.0.0", () => {
  console.log(`Lime Wheels API listening on http://0.0.0.0:${port}`);
});

function shutdown() {
  clearInterval(recoveryTimer);
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
