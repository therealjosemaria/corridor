import type { Db } from "./core";

export type FarePolicy = {
  id: string;
  currency: string;
  baseFareCents: number;
  perKilometreCents: number;
  perMinuteCents: number;
  minimumFareCents: number;
};

export function farePolicy(db: Db, policyId: string): FarePolicy {
  const row = db.prepare(
    `SELECT id, currency, base_fare_cents, per_kilometre_cents, per_minute_cents, minimum_fare_cents
     FROM fare_policies WHERE id = ?`
  ).get(policyId) as {
    id: string;
    currency: string;
    base_fare_cents: number;
    per_kilometre_cents: number;
    per_minute_cents: number;
    minimum_fare_cents: number;
  } | undefined;
  if (!row) throw new Error("NO_FARE_POLICY");
  return {
    id: row.id,
    currency: row.currency,
    baseFareCents: row.base_fare_cents,
    perKilometreCents: row.per_kilometre_cents,
    perMinuteCents: row.per_minute_cents,
    minimumFareCents: row.minimum_fare_cents,
  };
}

export function calculateFare(policy: FarePolicy, distanceMeters: number, durationSeconds: number) {
  const distanceFare = (distanceMeters / 1000) * policy.perKilometreCents;
  const timeFare = (durationSeconds / 60) * policy.perMinuteCents;
  const rawFare = Math.max(policy.minimumFareCents, policy.baseFareCents + distanceFare + timeFare);
  return Math.floor(rawFare / 10) * 10;
}
