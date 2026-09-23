"use client";

import { useCallback, useEffect, useState } from "react";
import CorridorShell from "@/components/corridor-shell";
import RideMap from "@/components/ride-map";
import RideQr from "@/components/ride-qr";
import { ApiError, corridorApi } from "@/lib/api-client";

type Ride = {
  publicId: string;
  status: "READY" | "ACTIVE" | "COMPLETED" | "INTERRUPTED" | "EXPIRED";
  pairingStatus: "UNPAIRED" | "PENDING" | "PAIRED" | "EXPIRED" | "INVALIDATED";
  qrUrl: string | null;
  riderCanRegenerateQr: boolean;
  durationSeconds: number;
  distanceMeters: number;
  fareCents: number | null;
  points: Array<{ latitude: number; longitude: number; accuracyMeters: number | null; speedMps: number | null; recordedAt: string }>;
};

export default function RiderRideClient({ publicId }: { publicId: string }) {
  const [ride, setRide] = useState<Ride | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);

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
    setQr(sessionStorage.getItem(`corridor:qr:${publicId}`));
    void refresh();
    const timer = window.setInterval(() => void refresh(), 3000);
    return () => window.clearInterval(timer);
  }, [publicId, refresh]);

  useEffect(() => {
    if (ride?.status !== "ACTIVE") return;
    if (!navigator.geolocation) {
      setError("Location is not available in this browser. The ride can continue, but distance may not update.");
      return;
    }
    let latest: GeolocationPosition | null = null;
    const watchId = navigator.geolocation.watchPosition((position) => {
      latest = position;
    }, () => {
      setError("Location permission is unavailable. The ride can continue, but distance may not update.");
    }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 });
    const timer = window.setInterval(() => {
      if (!latest) return;
      const position = latest;
      latest = null;
      void corridorApi(`/api/rides/${encodeURIComponent(publicId)}/location`, {
        method: "POST",
        body: JSON.stringify({
          clientSampleId: crypto.randomUUID(),
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracyMeters: Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : null,
          speedMps: position.coords.speed == null || !Number.isFinite(position.coords.speed) ? null : Math.max(0, position.coords.speed),
          recordedAt: new Date(position.timestamp).toISOString(),
        }),
      }).then(() => refresh()).catch((reason) => {
        if (reason instanceof ApiError && reason.code.startsWith("LOCATION_")) setMessage("A GPS sample was skipped; the ride continues.");
      });
    }, 10000);
    return () => {
      navigator.geolocation.clearWatch(watchId);
      window.clearInterval(timer);
    };
  }, [publicId, refresh, ride?.status]);

  function formatDuration(seconds: number) {
    const minutes = Math.floor(seconds / 60).toString().padStart(2, "0");
    const remainder = (seconds % 60).toString().padStart(2, "0");
    return `${minutes}:${remainder}`;
  }

  function formatFare(cents: number | null) {
    return cents == null ? "—" : `A$${(cents / 100).toFixed(2)}`;
  }

  async function pair() {
    setBusy(true);
    setMessage(null);
    try {
      await corridorApi(`/api/rides/${encodeURIComponent(publicId)}/pair`, { method: "POST", body: JSON.stringify({ code }) });
      setCode("");
      setMessage("Driver paired. They can now begin the ride.");
      await refresh();
    } catch (reason) {
      setError(reason instanceof ApiError && reason.code === "PAIRING_CODE_INVALID" ? "That code is not correct." : "We could not confirm the pairing.");
    } finally {
      setBusy(false);
    }
  }

  async function regenerate() {
    setBusy(true);
    try {
      const result = await corridorApi<{ qrUrl: string }>(`/api/rides/${encodeURIComponent(publicId)}/regenerate-qr`, { method: "POST" });
      sessionStorage.setItem(`corridor:qr:${publicId}`, result.qrUrl);
      setQr(result.qrUrl);
      setMessage("A new QR is ready.");
      await refresh();
    } catch {
      setError("We could not create a new QR right now.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <CorridorShell>
      <p className="text-sm font-medium uppercase tracking-[0.18em] text-blue-700">Rider</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">Show your QR</h1>
      <p className="mt-3 text-sm leading-6 text-slate-600">Ask a driver going your way, then show them this code.</p>
      {qr && ride?.status === "READY" && ride.pairingStatus === "UNPAIRED" ? <div className="mt-6"><RideQr value={qr} /></div> : null}
      {ride?.pairingStatus === "PENDING" ? (
        <section className="mt-6 rounded-2xl bg-slate-100 p-5">
          <h2 className="text-lg font-semibold">Enter the driver code</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">The driver should tell you the four-digit code shown on their phone.</p>
          <input className="mt-4 h-14 w-full rounded-xl border border-slate-300 px-4 text-center text-2xl tracking-[0.5em]" inputMode="numeric" maxLength={4} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 4))} aria-label="Four-digit driver code" />
          <button className="mt-4 min-h-14 w-full rounded-xl bg-slate-950 px-5 font-semibold text-white disabled:opacity-50" disabled={busy || code.length !== 4} onClick={pair}>CONFIRM PAIRING</button>
        </section>
      ) : null}
      {ride?.pairingStatus === "PAIRED" && ride.status === "READY" ? <p className="mt-6 rounded-xl bg-emerald-50 p-4 text-sm font-medium text-emerald-800">Driver paired. Waiting for them to begin.</p> : null}
      {ride?.status === "ACTIVE" ? <section className="mt-6"><div className="rounded-2xl border border-slate-200 bg-slate-950 p-5 text-white"><p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-300">Ride in progress</p><div className="mt-5 grid grid-cols-3 gap-3 text-center"><div><p className="text-2xl font-semibold tabular-nums">{formatDuration(ride.durationSeconds)}</p><p className="mt-1 text-xs text-slate-400">time</p></div><div><p className="text-2xl font-semibold tabular-nums">{(ride.distanceMeters / 1000).toFixed(2)}</p><p className="mt-1 text-xs text-slate-400">km</p></div><div><p className="text-2xl font-semibold tabular-nums">{formatFare(ride.fareCents)}</p><p className="mt-1 text-xs text-slate-400">fare</p></div></div></div><div className="mt-4"><RideMap points={ride.points} /></div></section> : null}
      {ride?.status === "READY" && ride.pairingStatus !== "PENDING" && ride.pairingStatus !== "PAIRED" ? <button className="mt-5 w-full text-sm font-medium text-slate-600 underline underline-offset-4" disabled={busy} onClick={regenerate}>QR not visible? Generate a new one</button> : null}
      {message ? <p className="mt-4 text-sm text-emerald-700">{message}</p> : null}
      {error ? <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm leading-6 text-red-800">{error}</p> : null}
      <p className="mt-8 text-center text-xs text-slate-400">{publicId}</p>
    </CorridorShell>
  );
}
