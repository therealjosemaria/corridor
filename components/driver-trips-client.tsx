"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import CorridorShell from "@/components/corridor-shell";
import { ApiError, corridorApi } from "@/lib/api-client";

type Trip = {
  publicId: string;
  createdAt: string;
  completedAt: string | null;
  durationSeconds: number;
  distanceMeters: number;
  fareCents: number | null;
};

export default function DriverTripsClient() {
  const [trips, setTrips] = useState<Trip[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void corridorApi<{ rides: Trip[] }>("/api/rides/driver-history")
      .then((result) => setTrips(result.rides))
      .catch((reason) => setError(reason instanceof ApiError && reason.code === "SERVICE_UNAVAILABLE" ? "CORRIDOR is temporarily unavailable. Please try again shortly." : "No completed trips are available on this device."));
  }, []);

  return (
    <CorridorShell>
      <p className="text-sm font-medium uppercase tracking-[0.18em] text-blue-700">Driver</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">Completed trips</h1>
      <p className="mt-3 text-sm leading-6 text-slate-600">Your trip records stay private to this device&apos;s guest session.</p>
      {error ? <p className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm leading-6 text-red-800">{error}</p> : null}
      <div className="mt-7 space-y-3">
        {trips.map((trip) => <article className="rounded-2xl border border-slate-200 p-5" key={trip.publicId}><div className="flex items-start justify-between gap-3"><div><p className="font-mono text-xs text-slate-500">{trip.publicId}</p><p className="mt-1 text-sm text-slate-600">{formatRecordTime(trip.completedAt, trip.createdAt)}</p></div><p className="text-lg font-semibold text-emerald-700">{formatFare(trip.fareCents)}</p></div><div className="mt-5 grid grid-cols-2 gap-3 text-center"><div className="rounded-xl bg-slate-100 p-3"><p className="font-semibold tabular-nums">{formatDuration(trip.durationSeconds)}</p><p className="mt-1 text-xs text-slate-500">time</p></div><div className="rounded-xl bg-slate-100 p-3"><p className="font-semibold tabular-nums">{(trip.distanceMeters / 1000).toFixed(2)} km</p><p className="mt-1 text-xs text-slate-500">distance</p></div></div><Link className="mt-4 inline-block text-sm font-semibold text-blue-700" href={`/driver/trips/${encodeURIComponent(trip.publicId)}`}>OPEN TRIP</Link></article>)}
        {!error && trips.length === 0 ? <p className="text-sm leading-6 text-slate-500">Completed CORRIDOR trips will appear here.</p> : null}
      </div>
    </CorridorShell>
  );
}

function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60).toString().padStart(2, "0");
  const remainder = (seconds % 60).toString().padStart(2, "0");
  return `${minutes}:${remainder}`;
}

function formatFare(cents: number | null) {
  return cents == null ? "—" : `A$${(cents / 100).toFixed(2)}`;
}

function formatRecordTime(completedAt: string | null, createdAt: string) {
  const timestamp = completedAt ?? createdAt;
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return completedAt ? "Completed date unavailable" : "Created date unavailable";
  return `${completedAt ? "Completed" : "Created"} ${date.toLocaleString()}`;
}
