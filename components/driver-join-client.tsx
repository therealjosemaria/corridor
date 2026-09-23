"use client";

import { useCallback, useEffect, useState } from "react";
import CorridorShell from "@/components/corridor-shell";
import { ApiError, corridorApi } from "@/lib/api-client";

type Ride = { status: "READY" | "ACTIVE" | "COMPLETED" | "INTERRUPTED" | "EXPIRED"; pairingStatus: "UNPAIRED" | "PENDING" | "PAIRED" | "EXPIRED" | "INVALIDATED" };

export default function DriverJoinClient({ publicId, token }: { publicId: string; token: string }) {
  const [ride, setRide] = useState<Ride | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const joined = sessionStorage.getItem(`corridor:joined:${publicId}`);
    if (!joined) {
      void corridorApi<{ pairingCode: string }>(`/api/rides/${encodeURIComponent(publicId)}/join?token=${encodeURIComponent(token)}`, { method: "POST" })
        .then((result) => {
          setCode(result.pairingCode);
          sessionStorage.setItem(`corridor:joined:${publicId}`, result.pairingCode);
        })
        .catch((reason) => setError(reason instanceof ApiError && reason.code === "SERVICE_UNAVAILABLE" ? "CORRIDOR is temporarily unavailable. Please try again shortly." : "This ride QR is expired or already in use."));
    } else {
      setCode(joined);
    }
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
      {ride?.status === "ACTIVE" ? <p className="mt-6 rounded-xl bg-emerald-50 p-4 text-sm font-medium text-emerald-800">Ride in progress.</p> : null}
      {error ? <p className="mt-6 rounded-lg bg-red-50 p-3 text-sm leading-6 text-red-800">{error}</p> : null}
    </CorridorShell>
  );
}
