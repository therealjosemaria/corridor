"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import CorridorShell from "@/components/corridor-shell";
import RideMeter from "@/components/ride-meter";
import { ApiError, corridorApi } from "@/lib/api-client";

const RideMap = dynamic(() => import("@/components/ride-map"), {
  ssr: false,
  loading: () => <div className="h-52 animate-pulse rounded-2xl bg-slate-100" />,
});

type Trip = {
  publicId: string;
  status: "COMPLETED";
  completedAt: string | null;
  createdAt: string;
  durationSeconds: number;
  distanceMeters: number;
  fareCents: number | null;
  minimumFareCents: number;
  points: Array<{ latitude: number; longitude: number; accuracyMeters: number | null; speedMps: number | null; recordedAt: string }>;
};

export default function DriverTripDetailClient({ publicId }: { publicId: string }) {
  const [trip, setTrip] = useState<Trip | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void corridorApi<{ ride: Trip }>(`/api/rides/${encodeURIComponent(publicId)}`)
      .then((result) => {
        if (result.ride.status !== "COMPLETED") {
          setError("This trip is not complete yet.");
          return;
        }
        setTrip(result.ride);
      })
      .catch((reason) => setError(reason instanceof ApiError && reason.code === "SERVICE_UNAVAILABLE" ? "Lime Wheels is temporarily unavailable. Please try again shortly." : "This completed trip is not available on this device."));
  }, [publicId]);

  return (
    <CorridorShell>
      <p className="text-sm font-medium uppercase tracking-[0.18em] text-blue-700">Driver</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">Completed trip</h1>
      {trip ? <section className="mt-6 rounded-2xl border border-slate-200 p-4"><p className="mb-3 text-sm text-slate-600">{formatRecordTime(trip.completedAt, trip.createdAt)}</p><RideMeter publicId={trip.publicId} durationSeconds={trip.durationSeconds} distanceMeters={trip.distanceMeters} fareCents={trip.fareCents} minimumFareCents={trip.minimumFareCents} completed /><div className="mt-4"><RideMap points={trip.points} /></div></section> : null}
      {error ? <p className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm leading-6 text-red-800">{error}</p> : null}
    </CorridorShell>
  );
}

function formatRecordTime(completedAt: string | null, createdAt: string) {
  const date = new Date(completedAt ?? createdAt);
  return Number.isNaN(date.getTime()) ? "date unavailable" : date.toLocaleString();
}
