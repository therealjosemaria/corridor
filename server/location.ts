import type { Db, Session } from "./core";

const MAX_ACCURACY_METERS = 50;
const MAX_TRAVEL_SPEED_MPS = 70;

export type LocationInput = {
  clientSampleId: string;
  latitude: number;
  longitude: number;
  accuracyMeters?: number | null;
  speedMps?: number | null;
  recordedAt: string;
  source?: "DIRECT" | "INDEXEDDB";
};

function validCoordinate(value: number, min: number, max: number) {
  return Number.isFinite(value) && value >= min && value <= max;
}

function haversineMeters(latitudeA: number, longitudeA: number, latitudeB: number, longitudeB: number) {
  const radians = Math.PI / 180;
  const dLatitude = (latitudeB - latitudeA) * radians;
  const dLongitude = (longitudeB - longitudeA) * radians;
  const a = Math.sin(dLatitude / 2) ** 2 + Math.cos(latitudeA * radians) * Math.cos(latitudeB * radians) * Math.sin(dLongitude / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function recordLocation(db: Db, publicId: string, rider: Session, input: LocationInput, now = new Date()) {
  if (rider.role !== "RIDER") throw new Error("RIDER_SESSION_REQUIRED");
  if (!input.clientSampleId || input.clientSampleId.length > 100) throw new Error("LOCATION_INVALID");
  if (!validCoordinate(input.latitude, -90, 90) || !validCoordinate(input.longitude, -180, 180)) throw new Error("LOCATION_INVALID");
  if (!input.recordedAt || Number.isNaN(new Date(input.recordedAt).getTime())) throw new Error("LOCATION_INVALID");
  if (input.accuracyMeters != null && (!Number.isFinite(input.accuracyMeters) || input.accuracyMeters < 0)) throw new Error("LOCATION_INVALID");
  if (input.speedMps != null && (!Number.isFinite(input.speedMps) || input.speedMps < 0)) throw new Error("LOCATION_INVALID");
  if (input.source != null && input.source !== "DIRECT" && input.source !== "INDEXEDDB") throw new Error("LOCATION_INVALID");
  if (input.accuracyMeters != null && input.accuracyMeters > MAX_ACCURACY_METERS) throw new Error("LOCATION_ACCURACY_REJECTED");

  const ride = db.prepare("SELECT id, status, rider_session_id, distance_meters, recovery_prompted_at, resumed_at FROM rides WHERE public_id = ?").get(publicId) as { id: string; status: string; rider_session_id: string; distance_meters: number; recovery_prompted_at: string | null; resumed_at: string | null } | undefined;
  if (!ride) throw new Error("RIDE_NOT_FOUND");
  if (ride.rider_session_id !== rider.id) throw new Error("RIDE_ACCESS_DENIED");
  if (ride.status !== "ACTIVE") throw new Error("RIDE_NOT_ACTIVE");
  if (ride.recovery_prompted_at != null && ride.resumed_at == null) throw new Error("RECOVERY_REQUIRED");

  const duplicate = db.prepare("SELECT cumulative_distance_meters FROM ride_points WHERE ride_id = ? AND client_sample_id = ?").get(ride.id, input.clientSampleId) as { cumulative_distance_meters: number } | undefined;
  if (duplicate) return { accepted: true, duplicate: true, distanceMeters: Math.round(duplicate.cumulative_distance_meters) };

  const previous = db.prepare(
    `SELECT latitude, longitude, recorded_at, cumulative_distance_meters
     FROM ride_points WHERE ride_id = ? ORDER BY recorded_at DESC, id DESC LIMIT 1`
  ).get(ride.id) as { latitude: number; longitude: number; recorded_at: string; cumulative_distance_meters: number } | undefined;

  const distanceDelta = previous ? haversineMeters(previous.latitude, previous.longitude, input.latitude, input.longitude) : 0;
  if (previous) {
    const elapsedSeconds = (new Date(input.recordedAt).getTime() - new Date(previous.recorded_at).getTime()) / 1000;
    if (elapsedSeconds <= 0 || distanceDelta / elapsedSeconds > MAX_TRAVEL_SPEED_MPS) throw new Error("LOCATION_JUMP_REJECTED");
  }

  const receivedAt = now.toISOString();
  const cumulativeDistance = (previous?.cumulative_distance_meters ?? 0) + distanceDelta;
  db.transaction(() => {
    db.prepare(
      `INSERT INTO ride_points (ride_id, client_sample_id, latitude, longitude, accuracy_meters, speed_mps, recorded_at, received_at, distance_delta_meters, cumulative_distance_meters, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(ride.id, input.clientSampleId, input.latitude, input.longitude, input.accuracyMeters ?? null, input.speedMps ?? null, input.recordedAt, receivedAt, distanceDelta, cumulativeDistance, input.source ?? "DIRECT");
    db.prepare("INSERT INTO ride_gps_events (ride_id, role, event, accuracy_meters, created_at) VALUES (?, 'RIDER', 'LOCATION_ACCEPTED', ?, ?)").run(ride.id, input.accuracyMeters ?? null, receivedAt);
    db.prepare("UPDATE rides SET distance_meters = CASE WHEN distance_meters > ? THEN distance_meters ELSE ? END, last_location_at = ?, last_activity_at = ? WHERE id = ? AND status = 'ACTIVE'").run(Math.round(cumulativeDistance), Math.round(cumulativeDistance), input.recordedAt, receivedAt, ride.id);
  })();

  console.info(JSON.stringify({ event: "gps_location", publicId, role: "RIDER", source: input.source ?? "DIRECT", outcome: "accepted", accuracyMeters: input.accuracyMeters ?? null, distanceDeltaMeters: Math.round(distanceDelta) }));
  return { accepted: true, duplicate: false, distanceMeters: Math.round(cumulativeDistance), distanceDeltaMeters: distanceDelta };
}

/**
 * Both phones contribute a private journey trace. Their distances are never added
 * together: that would charge the same road twice. The meter retains the furthest
 * accepted cumulative trace, so a driver's trace can cover a rider GPS failure.
 */
export function recordDriverLocation(db: Db, publicId: string, driver: Session, input: LocationInput, now = new Date()) {
  if (driver.role !== "DRIVER") throw new Error("DRIVER_SESSION_REQUIRED");
  if (!input.clientSampleId || input.clientSampleId.length > 100) throw new Error("LOCATION_INVALID");
  if (!validCoordinate(input.latitude, -90, 90) || !validCoordinate(input.longitude, -180, 180)) throw new Error("LOCATION_INVALID");
  if (!input.recordedAt || Number.isNaN(new Date(input.recordedAt).getTime())) throw new Error("LOCATION_INVALID");
  if (input.accuracyMeters != null && (!Number.isFinite(input.accuracyMeters) || input.accuracyMeters < 0 || input.accuracyMeters > MAX_ACCURACY_METERS)) throw new Error("LOCATION_ACCURACY_REJECTED");
  if (input.speedMps != null && (!Number.isFinite(input.speedMps) || input.speedMps < 0)) throw new Error("LOCATION_INVALID");
  if (input.source != null && input.source !== "DIRECT" && input.source !== "INDEXEDDB") throw new Error("LOCATION_INVALID");
  const ride = db.prepare("SELECT id, status, driver_session_id, recovery_prompted_at, resumed_at FROM rides WHERE public_id = ?").get(publicId) as { id: string; status: string; driver_session_id: string | null; recovery_prompted_at: string | null; resumed_at: string | null } | undefined;
  if (!ride) throw new Error("RIDE_NOT_FOUND");
  if (ride.driver_session_id !== driver.id) throw new Error("RIDE_ACCESS_DENIED");
  if (ride.status !== "ACTIVE") throw new Error("RIDE_NOT_ACTIVE");
  if (ride.recovery_prompted_at != null && ride.resumed_at == null) throw new Error("RECOVERY_REQUIRED");
  const duplicate = db.prepare("SELECT cumulative_distance_meters FROM driver_ride_points WHERE ride_id = ? AND client_sample_id = ?").get(ride.id, input.clientSampleId) as { cumulative_distance_meters: number } | undefined;
  if (duplicate) return { accepted: true, duplicate: true, distanceMeters: Math.round(duplicate.cumulative_distance_meters) };
  const previous = db.prepare(
    `SELECT latitude, longitude, recorded_at, cumulative_distance_meters
     FROM driver_ride_points WHERE ride_id = ? ORDER BY recorded_at DESC, id DESC LIMIT 1`
  ).get(ride.id) as { latitude: number; longitude: number; recorded_at: string; cumulative_distance_meters: number } | undefined;
  const distanceDelta = previous ? haversineMeters(previous.latitude, previous.longitude, input.latitude, input.longitude) : 0;
  if (previous) {
    const elapsedSeconds = (new Date(input.recordedAt).getTime() - new Date(previous.recorded_at).getTime()) / 1000;
    if (elapsedSeconds <= 0 || distanceDelta / elapsedSeconds > MAX_TRAVEL_SPEED_MPS) throw new Error("LOCATION_JUMP_REJECTED");
  }
  const receivedAt = now.toISOString();
  const cumulativeDistance = (previous?.cumulative_distance_meters ?? 0) + distanceDelta;
  db.transaction(() => {
    db.prepare(
      `INSERT INTO driver_ride_points (ride_id, client_sample_id, latitude, longitude, accuracy_meters, speed_mps, recorded_at, received_at, distance_delta_meters, cumulative_distance_meters, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(ride.id, input.clientSampleId, input.latitude, input.longitude, input.accuracyMeters ?? null, input.speedMps ?? null, input.recordedAt, receivedAt, distanceDelta, cumulativeDistance, input.source ?? "DIRECT");
    db.prepare("INSERT INTO ride_gps_events (ride_id, role, event, accuracy_meters, created_at) VALUES (?, 'DRIVER', 'LOCATION_ACCEPTED', ?, ?)").run(ride.id, input.accuracyMeters ?? null, receivedAt);
    db.prepare("UPDATE rides SET distance_meters = CASE WHEN distance_meters > ? THEN distance_meters ELSE ? END, last_location_at = ?, last_activity_at = ? WHERE id = ? AND status = 'ACTIVE'").run(Math.round(cumulativeDistance), Math.round(cumulativeDistance), input.recordedAt, receivedAt, ride.id);
  })();
  console.info(JSON.stringify({ event: "gps_location", publicId, role: "DRIVER", source: input.source ?? "DIRECT", outcome: "accepted", accuracyMeters: input.accuracyMeters ?? null, distanceDeltaMeters: Math.round(distanceDelta) }));
  return { accepted: true, duplicate: false, distanceMeters: Math.round(cumulativeDistance), distanceDeltaMeters: distanceDelta };
}

export const locationLimits = { MAX_ACCURACY_METERS, MAX_TRAVEL_SPEED_MPS };
