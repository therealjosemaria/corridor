import { randomBytes } from "node:crypto";
import type { Db, Session } from "./core";

const MAX_FEEDBACK_LENGTH = 2000;

function id() {
  return randomBytes(16).toString("hex");
}

export function submitIncidentFeedback(db: Db, publicId: string, driver: Session, rawMessage: string, now = new Date()) {
  if (driver.role !== "DRIVER") throw new Error("DRIVER_SESSION_REQUIRED");
  const message = rawMessage.trim();
  if (!message || message.length > MAX_FEEDBACK_LENGTH || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(message)) throw new Error("FEEDBACK_INVALID");
  const ride = db.prepare("SELECT id, status, driver_session_id FROM rides WHERE public_id = ?").get(publicId) as { id: string; status: string; driver_session_id: string | null } | undefined;
  if (!ride) throw new Error("RIDE_NOT_FOUND");
  if (ride.driver_session_id !== driver.id) throw new Error("RIDE_ACCESS_DENIED");
  if (ride.status !== "INTERRUPTED") throw new Error("FEEDBACK_NOT_ALLOWED");
  const existing = db.prepare("SELECT id FROM incident_feedback WHERE ride_id = ?").get(ride.id) as { id: string } | undefined;
  if (existing) return { submitted: true, alreadySubmitted: true };
  db.prepare("INSERT INTO incident_feedback (id, ride_id, message, created_at) VALUES (?, ?, ?, ?)").run(id(), ride.id, message, now.toISOString());
  return { submitted: true, alreadySubmitted: false };
}

export const feedbackLimits = { MAX_FEEDBACK_LENGTH };
