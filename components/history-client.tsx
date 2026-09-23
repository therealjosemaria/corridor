"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import CorridorShell from "@/components/corridor-shell";
import { ApiError, corridorApi } from "@/lib/api-client";

type HistoryRide = { publicId: string; status: string; durationSeconds: number; distanceMeters: number; fareCents: number | null; createdAt: string; completedAt: string | null; driverPayId: string | null; settlementMethod: string };

export default function HistoryClient() {
  const [rides, setRides] = useState<HistoryRide[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void corridorApi<{ rides: HistoryRide[] }>("/api/rides/history").then((result) => setRides(result.rides)).catch((reason) => setError(reason instanceof ApiError && reason.code === "SERVICE_UNAVAILABLE" ? "CORRIDOR is temporarily unavailable. Please try again shortly." : "No rider session was found on this device."));
  }, []);

  return (
    <CorridorShell>
      <p className="text-sm font-medium uppercase tracking-[0.18em] text-blue-700">Activity</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">Your travel history</h1>
      {error ? <p className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm leading-6 text-red-800">{error}</p> : null}
      <div className="mt-7 space-y-3">
        {rides.map((ride) => <div className="rounded-xl border border-slate-200 p-4" key={ride.publicId}><div className="flex items-center justify-between gap-3"><span className="font-mono text-xs text-slate-500">{ride.publicId}</span><span className="text-xs font-semibold uppercase text-slate-600">{ride.status}</span></div><p className="mt-2 text-xs text-slate-500">{formatRecordTime(ride.completedAt, ride.createdAt)}</p><div className="mt-3 flex justify-between text-sm"><span>{(ride.distanceMeters / 1000).toFixed(2)} km</span><span>{ride.fareCents == null ? "—" : `A$${(ride.fareCents / 100).toFixed(2)}`}</span></div>{ride.driverPayId ? <p className="mt-3 text-xs text-slate-500">PayID saved for banking handoff.</p> : null}<Link className="mt-4 inline-block text-sm font-semibold text-blue-700" href={`/ride/${encodeURIComponent(ride.publicId)}`}>OPEN RIDE</Link></div>)}
        {!error && rides.length === 0 ? <p className="text-sm leading-6 text-slate-500">Completed and active rides from this device will appear here.</p> : null}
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
