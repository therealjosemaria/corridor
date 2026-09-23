"use client";

import { useCallback, useEffect, useState } from "react";
import CorridorShell from "@/components/corridor-shell";
import { corridorApi } from "@/lib/api-client";

type PublicRide = { publicId: string; status: "ACTIVE" | "COMPLETED"; durationSeconds: number; distanceKm: number; fareCents: number; approximateStart: { latitude: number | null; longitude: number | null } | null; approximateEnd: { latitude: number | null; longitude: number | null } | null };

function minutes(seconds: number) {
  return `${Math.max(0, Math.round(seconds / 60))} min`;
}

export default function ActivityClient() {
  const [rides, setRides] = useState<PublicRide[]>([]);
  const refresh = useCallback(async () => {
    const result = await corridorApi<{ rides: PublicRide[] }>("/api/public/rides");
    setRides(result.rides);
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const active = rides.filter((ride) => ride.status === "ACTIVE").length;
  return (
    <CorridorShell showBackToHome>
      <p className="text-sm font-medium uppercase tracking-[0.18em] text-blue-700">CORRIDOR live</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">Activity</h1>
      <div className="mt-6 grid grid-cols-2 gap-3"><div className="rounded-xl bg-slate-950 p-4 text-white"><p className="text-2xl font-semibold">{active}</p><p className="mt-1 text-xs text-slate-300">active now</p></div><div className="rounded-xl bg-slate-100 p-4"><p className="text-2xl font-semibold">{rides.length}</p><p className="mt-1 text-xs text-slate-500">recent rides</p></div></div>
      <div className="mt-7 space-y-3">{rides.map((ride) => <div className="rounded-xl border border-slate-200 p-4" key={ride.publicId}><div className="flex items-center justify-between gap-3"><span className="font-mono text-xs text-slate-500">{ride.publicId}</span><span className="text-xs font-semibold uppercase text-slate-600">{ride.status}</span></div><div className="mt-3 flex justify-between text-sm"><span>{minutes(ride.durationSeconds)} · {ride.distanceKm.toFixed(1)} km</span><span>FARE A${(ride.fareCents / 100).toFixed(2)}</span></div></div>)}</div>
      <p className="mt-6 text-xs leading-5 text-slate-400">Public activity uses fresh ride IDs and approximate location fields. It does not publish PayIDs or exact route points.</p>
    </CorridorShell>
  );
}
