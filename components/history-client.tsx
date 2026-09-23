"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import CorridorShell from "@/components/corridor-shell";
import { ApiError, corridorApi } from "@/lib/api-client";

type RiderRide = {
  publicId: string;
  status: string;
  distanceMeters: number;
  fareCents: number | null;
  createdAt: string;
  completedAt: string | null;
  driverPayId: string | null;
};

type DriverTrip = {
  publicId: string;
  status: string;
  distanceMeters: number;
  fareCents: number | null;
  createdAt: string;
  completedAt: string | null;
};

type ActivityRecord = (RiderRide & { role: "RIDER" }) | (DriverTrip & { role: "DRIVER" });

export default function HistoryClient() {
  const [riderRides, setRiderRides] = useState<RiderRide[]>([]);
  const [driverTrips, setDriverTrips] = useState<DriverTrip[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.allSettled([
      corridorApi<{ rides: RiderRide[] }>("/api/rides/history"),
      corridorApi<{ rides: DriverTrip[] }>("/api/rides/driver-history"),
    ]).then((results) => {
      if (!active) return;
      const [rider, driver] = results;
      if (rider.status === "fulfilled") setRiderRides(rider.value.rides);
      if (driver.status === "fulfilled") setDriverTrips(driver.value.rides);
      const unavailable = results.some((result) => result.status === "rejected" && result.reason instanceof ApiError && result.reason.code === "SERVICE_UNAVAILABLE");
      if (unavailable) setError("CORRIDOR is temporarily unavailable. Please try again shortly.");
    });
    return () => { active = false; };
  }, []);

  const records = useMemo<ActivityRecord[]>(() => [
    ...riderRides.map((ride) => ({ ...ride, role: "RIDER" as const })),
    ...driverTrips.map((trip) => ({ ...trip, role: "DRIVER" as const })),
  ].sort((first, second) => new Date(second.completedAt ?? second.createdAt).getTime() - new Date(first.completedAt ?? first.createdAt).getTime()), [driverTrips, riderRides]);

  return (
    <CorridorShell>
      <p className="text-sm font-medium uppercase tracking-[0.18em] text-blue-700">Activity</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">Your travel history</h1>
      {error ? <p className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm leading-6 text-red-800">{error}</p> : null}
      <div className="mt-7 space-y-3">
        {records.map((record) => <article className="rounded-xl border border-slate-200 p-4" key={`${record.role}:${record.publicId}`}><div className="flex items-center justify-between gap-3"><span className="font-mono text-xs text-slate-500">{record.publicId}</span><span className="text-xs font-semibold uppercase text-slate-600">{record.status}</span></div><p className="mt-2 text-xs text-slate-500">{formatRecordTime(record.completedAt, record.createdAt)}</p><p className="mt-2 text-xs font-semibold uppercase tracking-[0.12em] text-blue-700">{record.role === "RIDER" ? "Rider" : "Driver"}</p><div className="mt-3 flex justify-between text-sm"><span>{(record.distanceMeters / 1000).toFixed(2)} km</span><span>{record.fareCents == null ? "—" : `A$${(record.fareCents / 100).toFixed(2)}`}</span></div>{record.role === "RIDER" && record.driverPayId ? <p className="mt-3 text-xs text-slate-500">PayID saved for banking handoff.</p> : null}<Link className="mt-4 inline-block text-sm font-semibold text-blue-700" href={record.role === "RIDER" ? `/ride/${encodeURIComponent(record.publicId)}` : `/driver/trips/${encodeURIComponent(record.publicId)}`}>{record.role === "RIDER" ? "OPEN RIDE" : "OPEN TRIP"}</Link></article>)}
        {!error && records.length === 0 ? <p className="text-sm leading-6 text-slate-500">Completed rides and driver trips from this device will appear here.</p> : null}
      </div>
    </CorridorShell>
  );
}

function formatRecordTime(completedAt: string | null, createdAt: string) {
  const timestamp = completedAt ?? createdAt;
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return completedAt ? "Completed date unavailable" : "Created date unavailable";
  return `${completedAt ? "Completed" : "Created"} ${date.toLocaleString()}`;
}
