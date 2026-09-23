import type { Db } from "./core";
import { calculateFare, farePolicy } from "./fare";

type PublicPoint = { latitude: number; longitude: number; recorded_at: string };

function approximate(value: number | null) {
  return value == null ? null : Math.round(value * 100) / 100;
}

function roundedDuration(startedAt: string | null, completedAt: string | null, now: Date) {
  if (!startedAt) return 0;
  return Math.max(0, Math.floor(((completedAt ? new Date(completedAt) : now).getTime() - new Date(startedAt).getTime()) / 1000));
}

export function publicActivity(db: Db, now = new Date()) {
  const rides = db.prepare(
    `SELECT id, public_id, status, started_at, completed_at, distance_meters, fare_cents, fare_policy_id
     FROM rides WHERE status IN ('ACTIVE', 'COMPLETED') ORDER BY last_activity_at DESC LIMIT 50`
  ).all() as Array<{ id: string; public_id: string; status: "ACTIVE" | "COMPLETED"; started_at: string | null; completed_at: string | null; distance_meters: number; fare_cents: number | null; fare_policy_id: string }>;

  return rides.map((ride) => {
    const durationSeconds = roundedDuration(ride.started_at, ride.completed_at, now);
    const fareCents = ride.fare_cents ?? calculateFare(farePolicy(db, ride.fare_policy_id), ride.distance_meters, durationSeconds);
    const first = db.prepare("SELECT latitude, longitude, recorded_at FROM ride_points WHERE ride_id = ? ORDER BY recorded_at ASC, id ASC LIMIT 1").get(ride.id) as PublicPoint | undefined;
    const last = db.prepare("SELECT latitude, longitude, recorded_at FROM ride_points WHERE ride_id = ? ORDER BY recorded_at DESC, id DESC LIMIT 1").get(ride.id) as PublicPoint | undefined;
    return {
      publicId: ride.public_id,
      status: ride.status,
      durationSeconds,
      distanceKm: Math.round((ride.distance_meters / 1000) * 10) / 10,
      fareCents,
      approximateStart: first ? { latitude: approximate(first.latitude), longitude: approximate(first.longitude) } : null,
      approximateEnd: last ? { latitude: approximate(last.latitude), longitude: approximate(last.longitude) } : null,
    };
  });
}
