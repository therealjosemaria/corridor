"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import CorridorShell from "@/components/corridor-shell";
import RideQr from "@/components/ride-qr";
import { ApiError, corridorApi } from "@/lib/api-client";

const RideMap = dynamic(() => import("@/components/ride-map"), {
  ssr: false,
  loading: () => <div className="h-52 animate-pulse rounded-2xl bg-slate-100" />,
});

type Ride = {
  publicId: string;
  status: "READY" | "ACTIVE" | "COMPLETED" | "INTERRUPTED" | "EXPIRED";
  pairingStatus: "UNPAIRED" | "PENDING" | "PAIRED" | "EXPIRED" | "INVALIDATED";
  qrUrl: string | null;
  riderCanRegenerateQr: boolean;
  durationSeconds: number;
  distanceMeters: number;
  fareCents: number | null;
  driverPayId: string | null;
  points: Array<{ latitude: number; longitude: number; accuracyMeters: number | null; speedMps: number | null; recordedAt: string }>;
  recoveryRequired: boolean;
  interruptionReason: string | null;
};

export default function RiderRideClient({ publicId }: { publicId: string }) {
  const [ride, setRide] = useState<Ride | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [payId, setPayId] = useState("");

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
    setQr(localStorage.getItem(`corridor:qr:${publicId}`));
    void refresh();
    const timer = window.setInterval(() => void refresh(), 3000);
    return () => window.clearInterval(timer);
  }, [publicId, refresh]);

  useEffect(() => {
    if (ride?.status !== "ACTIVE" || ride.recoveryRequired) return;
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
  }, [publicId, refresh, ride?.recoveryRequired, ride?.status]);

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
      localStorage.setItem(`corridor:qr:${publicId}`, result.qrUrl);
      setQr(result.qrUrl);
      setMessage("A new QR is ready.");
      await refresh();
    } catch {
      setError("We could not create a new QR right now.");
    } finally {
      setBusy(false);
    }
  }

  async function finalize() {
    setBusy(true);
    setError(null);
    try {
      await corridorApi(`/api/rides/${encodeURIComponent(publicId)}/finalize`, { method: "POST", body: JSON.stringify({ driverPayId: payId }) });
      setMessage("Ride recorded. Please confirm the recipient in your banking app.");
      await refresh();
    } catch (reason) {
      setError(reason instanceof ApiError && reason.code === "PAY_ID_INVALID" ? "Enter the driver's PayID before finalizing." : "We could not finalize the ride.");
    } finally {
      setBusy(false);
    }
  }

  async function copyPayId() {
    if (!ride?.driverPayId) return;
    await navigator.clipboard.writeText(ride.driverPayId);
    setMessage("PayID copied. Confirm the recipient in your banking app.");
  }

  async function resume() {
    setBusy(true);
    try {
      await corridorApi(`/api/rides/${encodeURIComponent(publicId)}/resume`, { method: "POST" });
      setMessage("Ride resumed.");
      await refresh();
    } catch {
      setError("The ride could not be resumed.");
    } finally {
      setBusy(false);
    }
  }

  async function interrupt() {
    setBusy(true);
    try {
      await corridorApi(`/api/rides/${encodeURIComponent(publicId)}/interrupt`, { method: "POST" });
      await refresh();
    } catch {
      setError("The ride could not be marked interrupted.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <CorridorShell showBackToHome>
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
      {ride?.recoveryRequired ? <section className="mt-6 rounded-2xl border border-amber-300 bg-amber-50 p-5"><p className="text-sm font-semibold uppercase tracking-[0.16em] text-amber-800">Connection interrupted</p><p className="mt-3 text-sm leading-6 text-amber-900">The server restarted while this ride was active. Is the ride still happening?</p><div className="mt-4 grid grid-cols-2 gap-3"><button className="min-h-12 rounded-xl bg-slate-950 px-3 text-sm font-semibold text-white disabled:opacity-50" disabled={busy} onClick={resume}>RESUME RIDE</button><button className="min-h-12 rounded-xl border border-amber-700 px-3 text-sm font-semibold text-amber-900 disabled:opacity-50" disabled={busy} onClick={interrupt}>END AS INTERRUPTED</button></div></section> : null}
      {ride?.status === "ACTIVE" ? <section className="mt-6"><div className="rounded-2xl border border-slate-200 bg-slate-950 p-5 text-white"><p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-300">{ride.recoveryRequired ? "Last known reading" : "Ride in progress"}</p><div className="mt-5 grid grid-cols-3 gap-3 text-center"><div><p className="text-2xl font-semibold tabular-nums">{formatDuration(ride.durationSeconds)}</p><p className="mt-1 text-xs text-slate-400">time</p></div><div><p className="text-2xl font-semibold tabular-nums">{(ride.distanceMeters / 1000).toFixed(2)}</p><p className="mt-1 text-xs text-slate-400">km</p></div><div><p className="text-2xl font-semibold tabular-nums">{formatFare(ride.fareCents)}</p><p className="mt-1 text-xs text-slate-400">fare</p></div></div></div><div className="mt-4"><RideMap points={ride.points} /></div></section> : null}
      {ride?.status === "ACTIVE" && !ride.recoveryRequired ? <section className="mt-5 rounded-2xl border border-slate-200 p-5"><h2 className="text-lg font-semibold">When you get off</h2><p className="mt-2 text-sm leading-6 text-slate-600">Ask for the driver&apos;s PayID. CORRIDOR calculates the fare; payment happens separately in your banking app.</p><input className="mt-4 h-14 w-full rounded-xl border border-slate-300 px-4" inputMode="tel" autoComplete="off" placeholder="Driver PayID" value={payId} onChange={(event) => setPayId(event.target.value)} /><button className="mt-4 min-h-14 w-full rounded-xl bg-blue-700 px-5 font-semibold text-white disabled:opacity-50" disabled={busy || !payId.trim()} onClick={finalize}>{busy ? "Finalizing…" : "FINALIZE RIDE"}</button></section> : null}
      {ride?.status === "INTERRUPTED" ? <section className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-5"><p className="text-sm font-semibold uppercase tracking-[0.16em] text-red-700">Ride interrupted</p><p className="mt-3 text-sm leading-6 text-red-900">This ride ended because the system could not confirm that it was still continuing. Last known measurements are shown for context only; no final fare or payment was verified.</p></section> : null}
      {ride?.status === "COMPLETED" ? <section className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-5"><p className="text-sm font-semibold uppercase tracking-[0.16em] text-emerald-700">Ride complete</p><div className="mt-4 grid grid-cols-3 gap-3 text-center"><div><p className="text-xl font-semibold tabular-nums">{formatDuration(ride.durationSeconds)}</p><p className="mt-1 text-xs text-emerald-700">time</p></div><div><p className="text-xl font-semibold tabular-nums">{(ride.distanceMeters / 1000).toFixed(2)}</p><p className="mt-1 text-xs text-emerald-700">km</p></div><div><p className="text-xl font-semibold tabular-nums">{formatFare(ride.fareCents)}</p><p className="mt-1 text-xs text-emerald-700">fare</p></div></div><div className="mt-5 flex gap-2"><div className="flex-1 rounded-lg bg-white px-3 py-3 text-sm text-slate-700">{ride.driverPayId ?? "No PayID recorded"}</div><button className="rounded-lg bg-white px-3 py-3 text-sm font-semibold text-slate-800" onClick={copyPayId} disabled={!ride.driverPayId}>COPY</button></div><p className="mt-3 text-xs leading-5 text-emerald-800">CORRIDOR does not verify external bank payment.</p></section> : null}
      {ride?.status === "READY" && ride.pairingStatus !== "PENDING" && ride.pairingStatus !== "PAIRED" ? <button className="mt-5 w-full text-sm font-medium text-slate-600 underline underline-offset-4" disabled={busy} onClick={regenerate}>QR not visible? Generate a new one</button> : null}
      {message ? <p className="mt-4 text-sm text-emerald-700">{message}</p> : null}
      {error ? <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm leading-6 text-red-800">{error}</p> : null}
      <p className="mt-8 text-center text-xs text-slate-400">{publicId}</p>
    </CorridorShell>
  );
}
