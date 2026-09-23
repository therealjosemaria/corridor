"use client";

import { useCallback, useEffect, useState } from "react";
import CorridorShell from "@/components/corridor-shell";
import { ApiError, corridorApi } from "@/lib/api-client";

type Ride = { status: "READY" | "ACTIVE" | "COMPLETED" | "INTERRUPTED" | "EXPIRED"; pairingStatus: "UNPAIRED" | "PENDING" | "PAIRED" | "EXPIRED" | "INVALIDATED"; durationSeconds: number; distanceMeters: number; fareCents: number | null };

export default function DriverJoinClient({ publicId, token }: { publicId: string; token: string }) {
  const [ride, setRide] = useState<Ride | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const joined = sessionStorage.getItem(`corridor:joined:${publicId}`);
    void corridorApi<{ ride: Ride }>(`/api/rides/${encodeURIComponent(publicId)}`)
      .then((result) => {
        setRide(result.ride);
        if (joined) setCode(joined);
      })
      .catch(() => {
        if (!token) {
          setError("This driver session is no longer available.");
          return;
        }
        void corridorApi<{ pairingCode: string }>(`/api/rides/${encodeURIComponent(publicId)}/join?token=${encodeURIComponent(token)}`, { method: "POST" })
          .then((result) => {
            setCode(result.pairingCode);
            sessionStorage.setItem(`corridor:joined:${publicId}`, result.pairingCode);
          })
          .catch((reason) => setError(reason instanceof ApiError && reason.code === "SERVICE_UNAVAILABLE" ? "CORRIDOR is temporarily unavailable. Please try again shortly." : "This ride QR is expired or already in use."));
      });
  }, [publicId, token]);

  const refresh = useCallback(async () => {
    try {
      const result = await corridorApi<{ ride: Ride }>(`/api/rides/${encodeURIComponent(publicId)}`);
      setRide(result.ride);
      setError(null);
    } catch (reason) {
      setError(reason instanceof ApiError && reason.code === "SERVICE_UNAVAILABLE" ? "Connection interrupted. Reconnecting…" : "This ride is not available.");
    }
  }, [publicId]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 3000);
    return () => window.clearInterval(timer);
  }, [publicId, refresh]);

  async function begin() {
    setBusy(true);
    try {
      await corridorApi(`/api/rides/${encodeURIComponent(publicId)}/begin`, { method: "POST" });
      await refresh();
    } catch {
      setError("The ride could not begin. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <CorridorShell>
      <p className="text-sm font-medium uppercase tracking-[0.18em] text-blue-700">Driver</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">CORRIDOR ride request</h1>
      <p className="mt-3 text-sm leading-6 text-slate-600">Tell this code to the rider. They will enter it to confirm that you are the driver they approached.</p>
      {code ? <div className="mt-8 rounded-2xl bg-slate-950 p-7 text-center text-white"><p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-300">Tell the rider</p><p className="mt-3 text-6xl font-semibold tracking-[0.28em]">{code}</p></div> : null}
      {ride?.pairingStatus === "PAIRED" && ride.status === "READY" ? <button className="mt-8 min-h-14 w-full rounded-xl bg-slate-950 px-5 text-base font-semibold text-white disabled:opacity-50" disabled={busy} onClick={begin}>{busy ? "Starting…" : "BEGIN RIDE"}</button> : null}
      {ride?.pairingStatus === "PENDING" ? <p className="mt-6 rounded-xl bg-amber-50 p-4 text-sm leading-6 text-amber-900">Waiting for the rider to confirm the code.</p> : null}
      {ride?.status === "ACTIVE" ? <section className="mt-6 rounded-2xl bg-slate-950 p-5 text-white"><p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-300">Ride in progress</p><div className="mt-5 grid grid-cols-3 gap-3 text-center"><div><p className="text-2xl font-semibold tabular-nums">{formatDuration(ride.durationSeconds)}</p><p className="mt-1 text-xs text-slate-400">time</p></div><div><p className="text-2xl font-semibold tabular-nums">{(ride.distanceMeters / 1000).toFixed(2)}</p><p className="mt-1 text-xs text-slate-400">km</p></div><div><p className="text-2xl font-semibold tabular-nums">{formatFare(ride.fareCents)}</p><p className="mt-1 text-xs text-slate-400">fare</p></div></div><p className="mt-5 text-center text-xs leading-5 text-slate-400">This is the current calculated fare. CORRIDOR does not process payment.</p></section> : null}
      {error ? <p className="mt-6 rounded-lg bg-red-50 p-3 text-sm leading-6 text-red-800">{error}</p> : null}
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
