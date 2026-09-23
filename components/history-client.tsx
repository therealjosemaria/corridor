"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import CorridorShell from "@/components/corridor-shell";
import { ApiError, corridorApi } from "@/lib/api-client";

type HistoryRide = { publicId: string; status: string; durationSeconds: number; distanceMeters: number; fareCents: number | null; createdAt: string };

export default function HistoryClient() {
  const [rides, setRides] = useState<HistoryRide[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void corridorApi<{ rides: HistoryRide[] }>("/api/rides/history").then((result) => setRides(result.rides)).catch((reason) => setError(reason instanceof ApiError && reason.code === "SERVICE_UNAVAILABLE" ? "CORRIDOR is temporarily unavailable." : "No rider session was found on this device."));
  }, []);

  return (
    <CorridorShell>
      <Link className="text-sm text-slate-500 underline" href="/">BACK TO CORRIDOR</Link>
      <p className="text-sm font-medium uppercase tracking-[0.18em] text-blue-700">Your activity</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">Activity</h1>
      {error ? <p className="mt-6 rounded-lg bg-slate-100 p-4 text-sm leading-6 text-slate-600">{error}</p> : null}
      <div className="mt-7 space-y-3">
        {rides.map((ride) => <div className="rounded-xl border border-slate-200 p-4" key={ride.publicId}><div className="flex items-center justify-between gap-3"><span className="font-mono text-xs text-slate-500">{ride.publicId}</span><span className="text-xs font-semibold uppercase text-slate-600">{ride.status}</span></div><div className="mt-3 flex justify-between text-sm"><span>{(ride.distanceMeters / 1000).toFixed(2)} km</span><span>{ride.fareCents == null ? "—" : `A$${(ride.fareCents / 100).toFixed(2)}`}</span></div></div>)}
        {!error && rides.length === 0 ? <p className="text-sm leading-6 text-slate-500">Completed and active rides from this device will appear here.</p> : null}
      </div>
    </CorridorShell>
  );
}
