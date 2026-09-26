import type { Db } from "./core";
import { calculateFare, farePolicy } from "./fare";

type AdminRideRow = {
  id: string;
  public_id: string;
  status: "READY" | "ACTIVE" | "COMPLETED" | "INTERRUPTED" | "EXPIRED";
  pairing_status: string;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  last_activity_at: string;
  last_location_at: string | null;
  distance_meters: number;
  duration_seconds: number | null;
  fare_cents: number | null;
  fare_policy_id: string;
  interruption_reason: string | null;
  point_count: number;
};

type AdminPointRow = {
  role: "RIDER" | "DRIVER";
  latitude: number;
  longitude: number;
  accuracy_meters: number | null;
  speed_mps: number | null;
  recorded_at: string;
  received_at: string;
  distance_delta_meters: number;
  cumulative_distance_meters: number;
  source: "DIRECT" | "INDEXEDDB";
};

function durationSeconds(ride: AdminRideRow, now: Date) {
  if (!ride.started_at) return 0;
  if (ride.duration_seconds != null) return ride.duration_seconds;
  return Math.max(0, Math.floor(((ride.completed_at ? new Date(ride.completed_at) : now).getTime() - new Date(ride.started_at).getTime()) / 1000));
}

function report(db: Db, ride: AdminRideRow, now: Date) {
  const duration = durationSeconds(ride, now);
  const fare = ride.fare_cents ?? (ride.status === "ACTIVE" ? calculateFare(farePolicy(db, ride.fare_policy_id), ride.distance_meters, duration) : null);
  return {
    publicId: ride.public_id,
    status: ride.status,
    pairingStatus: ride.pairing_status,
    createdAt: ride.created_at,
    startedAt: ride.started_at,
    completedAt: ride.completed_at,
    lastActivityAt: ride.last_activity_at,
    lastLocationAt: ride.last_location_at,
    durationSeconds: duration,
    distanceMeters: ride.distance_meters,
    fareCents: fare,
    pointCount: ride.point_count,
    interruptionReason: ride.interruption_reason,
  };
}

export function adminDashboard(db: Db, now = new Date()) {
  const activePolicyRow = db.prepare("SELECT id FROM fare_policies WHERE active_from <= ? AND (active_to IS NULL OR active_to > ?) ORDER BY active_from DESC LIMIT 1").get(now.toISOString(), now.toISOString()) as { id: string } | undefined;
  if (!activePolicyRow) throw new Error("NO_FARE_POLICY");
  const activePolicy = farePolicy(db, activePolicyRow.id);
  const rows = db.prepare(
    `SELECT r.id, r.public_id, r.status, r.pairing_status, r.created_at, r.started_at,
            r.completed_at, r.last_activity_at, r.last_location_at, r.distance_meters,
            r.duration_seconds, r.fare_cents, r.fare_policy_id, r.interruption_reason,
            (SELECT COUNT(*) FROM ride_points p WHERE p.ride_id = r.id) AS point_count
     FROM rides r
     ORDER BY r.last_activity_at DESC`
  ).all() as AdminRideRow[];
  const reports = rows.map((ride) => report(db, ride, now));
  const active = reports.filter((ride) => ride.status === "ACTIVE");
  const todayStart = new Date(now);
  todayStart.setUTCHours(0, 0, 0, 0);
  const completedToday = reports.filter((ride) => ride.status === "COMPLETED" && ride.completedAt != null && new Date(ride.completedAt).getTime() >= todayStart.getTime());
  const feedback = db.prepare(
    `SELECT f.id, r.public_id AS publicId, f.message, f.created_at AS createdAt, f.status
     FROM incident_feedback f JOIN rides r ON r.id = f.ride_id
     ORDER BY f.created_at DESC`
  ).all() as Array<{ id: string; publicId: string; message: string; createdAt: string; status: "NEW" | "REVIEWED" }>;
  return {
    summary: {
      activeNow: active.length,
      readyNow: reports.filter((ride) => ride.status === "READY").length,
      completedToday: completedToday.length,
      distanceTodayMeters: completedToday.reduce((total, ride) => total + ride.distanceMeters, 0),
      faresCalculatedTodayCents: completedToday.reduce((total, ride) => total + (ride.fareCents ?? 0), 0),
    },
    activeRides: active,
    reports,
    feedback,
    farePolicy: {
      currency: activePolicy.currency,
      baseFareCents: activePolicy.baseFareCents,
      minimumFareCents: activePolicy.minimumFareCents,
      perKilometreCents: activePolicy.perKilometreCents,
      perMinuteCents: activePolicy.perMinuteCents,
      roundingIncrementCents: 10,
    },
  };
}

/** Private, operational telemetry. It is never included in public activity. */
export function adminRideTelemetry(db: Db, publicId: string, now = new Date()) {
  const ride = db.prepare(
    `SELECT r.id, r.public_id, r.status, r.pairing_status, r.created_at, r.started_at,
            r.completed_at, r.last_activity_at, r.last_location_at, r.distance_meters,
            r.duration_seconds, r.fare_cents, r.fare_policy_id, r.interruption_reason,
            (SELECT COUNT(*) FROM ride_points p WHERE p.ride_id = r.id) AS point_count
     FROM rides r WHERE r.public_id = ?`
  ).get(publicId) as AdminRideRow | undefined;
  if (!ride) throw new Error("RIDE_NOT_FOUND");
  const points = db.prepare(
    `SELECT * FROM (
       SELECT 'RIDER' AS role, latitude, longitude, accuracy_meters, speed_mps, recorded_at, received_at,
              distance_delta_meters, cumulative_distance_meters, source
       FROM ride_points WHERE ride_id = ?
       UNION ALL
       SELECT 'DRIVER' AS role, latitude, longitude, accuracy_meters, speed_mps, recorded_at, received_at,
              distance_delta_meters, cumulative_distance_meters, source
       FROM driver_ride_points WHERE ride_id = ?
     ) ORDER BY recorded_at DESC LIMIT 200`
  ).all(ride.id, ride.id) as AdminPointRow[];
  const gpsEvents = db.prepare(
    `SELECT role, event, accuracy_meters AS accuracyMeters, created_at AS createdAt
     FROM ride_gps_events WHERE ride_id = ? AND event LIKE 'READINESS_%' ORDER BY id DESC LIMIT 50`
  ).all(ride.id) as Array<{ role: "RIDER" | "DRIVER"; event: string; accuracyMeters: number | null; createdAt: string }>;
  return {
    ride: report(db, ride, now),
    points: points.reverse().map((point) => ({
      role: point.role,
      latitude: point.latitude,
      longitude: point.longitude,
      accuracyMeters: point.accuracy_meters,
      speedMps: point.speed_mps,
      recordedAt: point.recorded_at,
      receivedAt: point.received_at,
      distanceDeltaMeters: point.distance_delta_meters,
      cumulativeDistanceMeters: point.cumulative_distance_meters,
      source: point.source,
    })),
    gpsEvents,
  };
}
