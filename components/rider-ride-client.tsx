"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import CorridorShell from "@/components/corridor-shell";
import RideQr from "@/components/ride-qr";
import RideMeter from "@/components/ride-meter";
import PairingExpiry from "@/components/pairing-expiry";
import RoleMarker from "@/components/role-marker";
import { useLiveDuration } from "@/components/use-live-duration";
import { useScreenWakeLock } from "@/components/use-screen-wake-lock";
import { ApiError, corridorApi } from "@/lib/api-client";
import { acknowledgeGpsSample, clearRideGpsOutbox, markGpsSampleForRetry, pendingGpsSamples, queueGpsSample, type QueuedGpsSample } from "@/lib/gps-outbox";

const RideMap = dynamic(() => import("@/components/ride-map"), {
  ssr: false,
  loading: () => <div className="h-52 animate-pulse rounded-2xl bg-slate-100" />,
});

type SettlementMethod = "PAYID" | "CASH" | "OTHER" | "NOT_RECORDED";
type PayIdType = "MOBILE" | "EMAIL" | "OTHER";
type Ride = {
  publicId: string;
  status: "READY" | "ACTIVE" | "COMPLETED" | "INTERRUPTED" | "EXPIRED";
  pairingStatus: "UNPAIRED" | "PENDING" | "PAIRED" | "EXPIRED" | "INVALIDATED";
  qrUrl: string | null;
  riderCanRegenerateQr: boolean;
  pairingExpiresAt: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  durationSeconds: number;
  distanceMeters: number;
  fareCents: number | null;
  driverPayId: string | null;
  settlementMethod: SettlementMethod;
  points: Array<{ latitude: number; longitude: number; accuracyMeters: number | null; speedMps: number | null; recordedAt: string }>;
  recoveryRequired: boolean;
  interruptionReason: string | null;
  gpsReadiness: { rider: boolean; driver: boolean };
};

const SERVICE_UNAVAILABLE = "Connection interrupted. Reconnecting…";
const payIdTypeDetails: Record<PayIdType, { label: string; placeholder: string; inputMode: "tel" | "email" | "text" }> = {
  MOBILE: { label: "Mobile", placeholder: "04xx xxx xxx", inputMode: "tel" },
  EMAIL: { label: "Email", placeholder: "name@example.com", inputMode: "email" },
  OTHER: { label: "Other", placeholder: "ABN or organisation identifier", inputMode: "text" },
};

export default function RiderRideClient({ publicId }: { publicId: string }) {
  const [ride, setRide] = useState<Ride | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [safeToBeginConfirmed, setSafeToBeginConfirmed] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [copyMessage, setCopyMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [payId, setPayId] = useState("");
  const [payIdType, setPayIdType] = useState<PayIdType>("MOBILE");
  const [settlementMethod, setSettlementMethod] = useState<SettlementMethod>("NOT_RECORDED");
  const [connectionHealthy, setConnectionHealthy] = useState(true);
  const [backgroundedDuringRide, setBackgroundedDuringRide] = useState(false);
  const [gpsCheckMessage, setGpsCheckMessage] = useState<string | null>(null);
  const [gpsCheckInFlight, setGpsCheckInFlight] = useState(false);
  const riderGpsAttempted = useRef(false);
  const copyToastTimer = useRef<number | null>(null);
  const activeRide = ride?.status === "ACTIVE" && !ride.recoveryRequired;
  const displayDuration = useLiveDuration(ride?.startedAt ?? null, ride?.durationSeconds ?? 0, activeRide && connectionHealthy);
  const wakeLock = useScreenWakeLock(activeRide);

  const refresh = useCallback(async () => {
    try {
      const result = await corridorApi<{ ride: Ride }>(`/api/rides/${encodeURIComponent(publicId)}`);
      setRide(result.ride);
      setError(null);
      setConnectionHealthy(true);
      window.dispatchEvent(new Event("corridor-api-available"));
    } catch (reason) {
      setConnectionHealthy(false);
      setError(reason instanceof ApiError && reason.code === "SERVICE_UNAVAILABLE" ? SERVICE_UNAVAILABLE : "This ride is not available.");
    }
  }, [publicId]);

  useEffect(() => {
    setQr(localStorage.getItem(`corridor:qr:${publicId}`));
    void refresh();
    const timer = window.setInterval(() => void refresh(), 3000);
    return () => window.clearInterval(timer);
  }, [publicId, refresh]);

  useEffect(() => () => { if (copyToastTimer.current != null) window.clearTimeout(copyToastTimer.current); }, []);

  const requestRideGps = useCallback(async () => {
    setError(null);
    if (!navigator.geolocation) {
      await corridorApi(`/api/rides/${encodeURIComponent(publicId)}/gps-readiness`, { method: "POST", body: JSON.stringify({ status: "UNAVAILABLE" }) }).catch(() => undefined);
      setGpsCheckMessage("Location is unavailable in this browser.");
      setGpsCheckInFlight(false);
      return;
    }
    setGpsCheckInFlight(true);
    setGpsCheckMessage("Checking your location — this can take up to 20 seconds.");
    void corridorApi(`/api/rides/${encodeURIComponent(publicId)}/gps-readiness`, { method: "POST", body: JSON.stringify({ status: "REQUESTED" }) }).catch(() => undefined);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        void corridorApi(`/api/rides/${encodeURIComponent(publicId)}/gps-readiness`, { method: "POST", body: JSON.stringify({ status: "READY", accuracyMeters: position.coords.accuracy, latitude: position.coords.latitude, longitude: position.coords.longitude, recordedAt: new Date(position.timestamp).toISOString() }) })
          .then(() => { setGpsCheckMessage("Location ready."); return refresh(); })
          .catch((reason) => setGpsCheckMessage(reason instanceof ApiError && reason.code === "LOCATION_ACCURACY_REJECTED" ? "Location is not accurate enough yet. Move near a window or outdoors, then try again." : reason instanceof ApiError && reason.code === "SERVICE_UNAVAILABLE" ? "Lime Wheels could not confirm this location. Check your connection, then try again." : "Location could not be confirmed by Lime Wheels. Try again."))
          .finally(() => setGpsCheckInFlight(false));
      },
      (positionError) => {
        const status = positionError.code === positionError.PERMISSION_DENIED ? "DENIED" : positionError.code === positionError.TIMEOUT ? "TIMEOUT" : "UNAVAILABLE";
        void corridorApi(`/api/rides/${encodeURIComponent(publicId)}/gps-readiness`, { method: "POST", body: JSON.stringify({ status }) }).catch(() => undefined);
        setGpsCheckMessage(status === "DENIED" ? "Location is blocked. In Safari’s website settings, allow Location while using the site, then tap Check location again." : status === "TIMEOUT" ? "Location took too long. Stay still near a window or outdoors, then try again." : "Location could not be found. Try again.");
        setGpsCheckInFlight(false);
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    );
  }, [publicId, refresh]);

  useEffect(() => {
    if (ride?.status !== "READY" || ride.pairingStatus !== "PAIRED" || ride.gpsReadiness.rider || riderGpsAttempted.current) return;
    riderGpsAttempted.current = true;
    void requestRideGps();
  }, [requestRideGps, ride?.gpsReadiness.rider, ride?.pairingStatus, ride?.status]);

  useEffect(() => {
    if (ride?.status !== "ACTIVE" || ride.recoveryRequired) return;
    if (!navigator.geolocation) {
      setError("Location is not available in this browser. The ride can continue, but distance may not update.");
      return;
    }
    let active = true;
    let uploading = false;
    let flushing = false;
    const locationOptions = { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 };
    const locationError = () => {
      if (active) setError("Location permission is unavailable. The ride can continue, but distance may not update.");
    };
    const send = async (sample: QueuedGpsSample, source: "DIRECT" | "INDEXEDDB") => {
      if (uploading) return false;
      uploading = true;
      try {
        await corridorApi(`/api/rides/${encodeURIComponent(publicId)}/location`, {
        method: "POST",
        body: JSON.stringify({
          clientSampleId: sample.clientSampleId,
          latitude: sample.latitude,
          longitude: sample.longitude,
          accuracyMeters: sample.accuracyMeters,
          speedMps: sample.speedMps,
          recordedAt: sample.recordedAt,
          source,
        }),
        });
        await acknowledgeGpsSample(sample.id).catch(() => undefined);
        if (active) void refresh();
        return true;
      } catch (reason) {
        if (reason instanceof ApiError && reason.code.startsWith("LOCATION_")) {
          await acknowledgeGpsSample(sample.id).catch(() => undefined);
        } else await markGpsSampleForRetry(sample).catch(() => undefined);
        return false;
      } finally {
        uploading = false;
      }
    };
    const flush = async () => {
      if (flushing || uploading) return;
      flushing = true;
      try {
        let recoveredBatch = false;
        for (const sample of await pendingGpsSamples(publicId, "RIDER")) {
          const source = recoveredBatch || sample.attempts > 0 ? "INDEXEDDB" : "DIRECT";
          if (!await send(sample, source)) break;
          if (source === "INDEXEDDB") recoveredBatch = true;
        }
      } finally {
        flushing = false;
      }
    };
    const queueAndFlush = (position: GeolocationPosition) => {
      const sample = { publicId, role: "RIDER" as const, clientSampleId: crypto.randomUUID(), latitude: position.coords.latitude, longitude: position.coords.longitude, accuracyMeters: Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : null, speedMps: position.coords.speed == null || !Number.isFinite(position.coords.speed) ? null : Math.max(0, position.coords.speed), recordedAt: new Date(position.timestamp).toISOString() };
      void queueGpsSample(sample)
        .then(() => flush())
        .catch(() => {
          if (active) setMessage("GPS could not be saved locally; retrying when possible.");
          void send({ ...sample, id: crypto.randomUUID(), queuedAt: new Date().toISOString(), attempts: 0 }, "DIRECT");
        });
    };
    // Mobile watch callbacks are opportunistic. Request a fresh fix at each
    // assigned slot so rider/driver schedules do not silently skip samples.
    const captureSlot = () => navigator.geolocation.getCurrentPosition((position) => {
      if (active) queueAndFlush(position);
    }, locationError, locationOptions);
    captureSlot();
    const cycleMs = 20_000;
    const startedAt = new Date(ride.startedAt ?? Date.now()).getTime();
    const phase = ((Date.now() - startedAt) % cycleMs + cycleMs) % cycleMs;
    let delay = (cycleMs - phase) % cycleMs;
    if (delay < 250) delay += cycleMs;
    let repeatingTimer: number | null = null;
    const firstTimer = window.setTimeout(() => {
      captureSlot();
      repeatingTimer = window.setInterval(captureSlot, cycleMs);
    }, delay);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        navigator.geolocation.getCurrentPosition((position) => {
          queueAndFlush(position);
        }, locationError, locationOptions);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    const onOnline = () => { void flush(); };
    window.addEventListener("online", onOnline);
    window.addEventListener("corridor-api-available", onOnline);
    return () => {
      active = false;
      window.clearTimeout(firstTimer);
      if (repeatingTimer != null) window.clearInterval(repeatingTimer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("corridor-api-available", onOnline);
    };
  }, [publicId, refresh, ride?.recoveryRequired, ride?.startedAt, ride?.status]);

  useEffect(() => {
    const status = ride?.status;
    if (status && ["COMPLETED", "INTERRUPTED", "EXPIRED"].includes(status)) void clearRideGpsOutbox(publicId, "RIDER").catch(() => undefined);
  }, [publicId, ride?.status]);

  useEffect(() => {
    if (!activeRide) {
      setBackgroundedDuringRide(false);
      return;
    }
    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible") setBackgroundedDuringRide(true);
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [activeRide]);

  async function pair() {
    setBusy(true);
    setMessage(null);
    try {
      await corridorApi(`/api/rides/${encodeURIComponent(publicId)}/pair`, { method: "POST", body: JSON.stringify({ code }) });
      setCode("");
      await refresh();
    } catch (reason) {
      setError(reason instanceof ApiError && reason.code === "PAIRING_CODE_INVALID" ? "That code is not correct." : "We could not confirm the pairing.");
    } finally {
      setBusy(false);
    }
  }

  async function regenerate() {
    setBusy(true);
    setMessage(null);
    try {
      const result = await corridorApi<{ qrUrl: string }>(`/api/rides/${encodeURIComponent(publicId)}/regenerate-qr`, { method: "POST" });
      localStorage.setItem(`corridor:qr:${publicId}`, result.qrUrl);
      setQr(result.qrUrl);
      await refresh();
    } catch {
      setError("We could not create a new QR right now.");
    } finally {
      setBusy(false);
    }
  }

  async function begin() {
    setBusy(true);
    setError(null);
    try {
      await corridorApi(`/api/rides/${encodeURIComponent(publicId)}/begin`, { method: "POST" });
      await refresh();
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === "GPS_READINESS_REQUIRED_DRIVER") setError("The driver needs to complete a fresh location check before the ride can begin.");
      else if (reason instanceof ApiError && reason.code === "GPS_READINESS_REQUIRED_RIDER_DRIVER") setError("Both phones need to complete a fresh location check before the ride can begin.");
      else if (reason instanceof ApiError && reason.code === "GPS_PROXIMITY_REQUIRED") setError("The rider and driver are more than 250 m apart. Move closer, then check location again.");
      else if (reason instanceof ApiError && reason.code === "SERVICE_UNAVAILABLE") setError("Lime Wheels is temporarily unavailable. Please try again shortly.");
      else setError("The ride could not begin. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function finalize() {
    setBusy(true);
    setError(null);
    try {
      await corridorApi(`/api/rides/${encodeURIComponent(publicId)}/finalize`, {
        method: "POST",
        body: JSON.stringify({ driverPayId: payId, settlementMethod }),
      });
      setMessage(null);
      await refresh();
    } catch (reason) {
      setError(reason instanceof ApiError && reason.code === "PAY_ID_INVALID" ? "The PayID is not valid." : "We could not finalize the ride.");
    } finally {
      setBusy(false);
    }
  }

  async function copyText(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopyMessage(`${label} copied.`);
      if (copyToastTimer.current != null) window.clearTimeout(copyToastTimer.current);
      copyToastTimer.current = window.setTimeout(() => setCopyMessage(null), 2500);
    } catch {
      setError("Copy is unavailable in this browser. Select the value and copy it manually.");
    }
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

  const header = riderHeader(ride);
  const completedReference = `Lime Wheels ${publicId}`;

  return (
    <CorridorShell>
      <RoleMarker role="RIDER" />
      {ride?.status !== "ACTIVE" && ride?.status !== "COMPLETED" && !(ride?.status === "READY" && (ride.pairingStatus === "UNPAIRED" || ride.pairingStatus === "PAIRED" || ride.pairingStatus === "PENDING")) ? <><h1 className="mt-3 text-3xl font-semibold tracking-tight">{header.title}</h1>{header.description ? <p className="mt-3 text-sm leading-6 text-slate-600">{header.description}</p> : null}</> : null}

      {qr && ride?.status === "READY" && ride.pairingStatus === "UNPAIRED" ? <div className="mt-6"><RideQr value={qr} /></div> : null}
      {ride?.pairingStatus === "PENDING" ? <section className="mt-6 rounded-2xl bg-slate-100 p-5"><h2 className="text-lg font-semibold">Enter the driver code</h2><p className="mt-2 text-sm leading-6 text-slate-600">The driver should tell you the four-digit code shown on their phone.</p><PairingExpiry expiresAt={ride.pairingExpiresAt} /><input className="mt-4 h-14 w-full rounded-xl border border-slate-300 px-4 text-center text-2xl tracking-[0.5em]" inputMode="numeric" maxLength={4} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 4))} aria-label="Four-digit driver code" /><button className="mt-4 min-h-14 w-full rounded-xl bg-slate-950 px-5 font-semibold text-white disabled:opacity-50" disabled={busy || code.length !== 4} onClick={pair}>CONFIRM PAIRING</button><button className="mt-4 min-h-11 w-full text-sm font-medium text-slate-600 underline underline-offset-4 disabled:opacity-50" disabled={busy} onClick={regenerate}>Plans changed? Cancel pairing and start again</button></section> : null}
      {ride?.pairingStatus === "PAIRED" && ride.status === "READY" ? <section className={`mt-6 rounded-xl p-4 text-sm font-medium ${ride.gpsReadiness.rider ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`}><p>{ride.gpsReadiness.rider ? ride.gpsReadiness.driver ? "Both phones have a fresh location. You can begin." : "Your location is ready. Waiting for the driver." : gpsCheckMessage ?? "Checking location automatically…"}</p>{(!ride.gpsReadiness.rider || error?.includes("more than 250 m")) && !gpsCheckInFlight ? <button className="mt-3 min-h-11 rounded-lg border border-amber-700 px-4 text-xs font-semibold" onClick={() => { riderGpsAttempted.current = true; void requestRideGps(); }}>CHECK LOCATION</button> : null}{ride.gpsReadiness.rider && ride.gpsReadiness.driver ? <section className="mt-5 rounded-2xl border border-emerald-200 bg-white p-5 text-slate-950"><h2 className="text-lg font-semibold">Begin ride</h2><label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl bg-slate-50 p-3 text-sm leading-5 text-slate-700"><input className="mt-0.5 h-5 w-5 shrink-0 accent-blue-700" type="checkbox" checked={safeToBeginConfirmed} onChange={(event) => setSafeToBeginConfirmed(event.target.checked)} /><span>I have checked that it is safe to begin the ride.</span></label><button className="mt-5 min-h-14 w-full rounded-xl bg-blue-700 px-5 font-semibold text-white disabled:opacity-50" disabled={busy || !safeToBeginConfirmed} onClick={begin}>{busy ? "Starting…" : "BEGIN RIDE"}</button></section> : null}</section> : null}
      {ride?.pairingStatus === "PAIRED" && ride.status === "READY" ? <button className="mt-5 w-full text-sm font-medium text-slate-600 underline underline-offset-4" disabled={busy} onClick={regenerate}>Use a different driver? Generate a new QR</button> : null}
      {ride?.recoveryRequired ? <section className="mt-6 rounded-2xl border border-amber-300 bg-amber-50 p-5"><p className="text-sm font-semibold uppercase tracking-[0.16em] text-amber-800">Connection interrupted</p><p className="mt-3 text-sm leading-6 text-amber-900">The server restarted while this ride was active. Is the ride still happening?</p><div className="mt-4 grid grid-cols-2 gap-3"><button className="min-h-12 rounded-xl bg-slate-950 px-3 text-sm font-semibold text-white disabled:opacity-50" disabled={busy} onClick={resume}>RESUME RIDE</button><button className="min-h-12 rounded-xl border border-amber-700 px-3 text-sm font-semibold text-amber-900 disabled:opacity-50" disabled={busy} onClick={interrupt}>END AS INTERRUPTED</button></div></section> : null}

      {ride?.status === "ACTIVE" ? <section className="mt-6"><RideMeter publicId={ride.publicId} durationSeconds={displayDuration} distanceMeters={ride.distanceMeters} fareCents={ride.fareCents} connectionHealthy={connectionHealthy && !ride.recoveryRequired} />{wakeLock.state === "ACTIVE" ? <p className="mt-3 text-xs text-emerald-700">Keep screen on is active while Lime Wheels remains visible.</p> : wakeLock.state === "UNAVAILABLE" || wakeLock.state === "BLOCKED" ? <p className="mt-3 text-xs leading-5 text-amber-800">This browser could not keep the screen on. Keep this page open and unlocked.</p> : null}{backgroundedDuringRide ? <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm leading-5 text-amber-900">Lime Wheels was in the background. Location updates may have paused; keep this page in front while travelling.</p> : null}<div className="mt-4"><RideMap points={ride.points} /></div></section> : null}
      {ride?.status === "ACTIVE" && !ride.recoveryRequired ? <section className="mt-5 rounded-2xl border border-slate-200 p-5"><h2 className="text-lg font-semibold">Before you get off</h2><p className="mt-2 text-sm leading-6 text-slate-600">Save PayID details to pay the driver through your banking app, or select Cash.</p><div className="mt-4 grid grid-cols-2 gap-2">{(["PAYID", "CASH"] as const).map((method) => <button key={method} className={`min-h-12 rounded-xl border px-2 text-sm font-semibold ${settlementMethod === method ? "border-blue-700 bg-blue-50 text-blue-800" : "border-slate-200 text-slate-700"}`} onClick={() => setSettlementMethod(method)}>{method === "PAYID" ? "PayID" : "Cash"}</button>)}</div>{settlementMethod === "PAYID" ? <><label className="mt-5 block text-sm font-medium text-slate-800">PayID type <span className="font-normal text-slate-500">(optional)</span></label><div className="mt-2 grid grid-cols-3 gap-2">{(["MOBILE", "EMAIL", "OTHER"] as const).map((type) => <button key={type} className={`min-h-11 rounded-xl border px-2 text-sm font-semibold ${payIdType === type ? "border-blue-700 bg-blue-50 text-blue-800" : "border-slate-200 text-slate-700"}`} onClick={() => setPayIdType(type)}>{payIdTypeDetails[type].label}</button>)}</div><label className="mt-5 block text-sm font-medium text-slate-800" htmlFor="driver-payid">Driver {payIdTypeDetails[payIdType].label} PayID <span className="font-normal text-slate-500">(optional)</span></label><input id="driver-payid" className="mt-2 h-14 w-full rounded-xl border border-slate-300 px-4" autoComplete="off" inputMode={payIdTypeDetails[payIdType].inputMode} placeholder={payIdTypeDetails[payIdType].placeholder} value={payId} onChange={(event) => setPayId(event.target.value)} /><p className="mt-2 text-xs leading-5 text-slate-500">Add it before finalizing to keep it ready to copy into your banking app.</p></> : null}<button className="mt-5 min-h-14 w-full rounded-xl bg-blue-700 px-5 font-semibold text-white disabled:opacity-50" disabled={busy || !connectionHealthy} onClick={finalize}>{busy ? "Finalizing…" : "FINALIZE RIDE"}</button>{!connectionHealthy ? <p className="mt-3 text-sm text-red-800">Connection interrupted. Finalizing will be available when Lime Wheels reconnects.</p> : null}</section> : null}

      {ride?.status === "INTERRUPTED" ? <section className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-5"><p className="text-sm font-semibold uppercase tracking-[0.16em] text-red-700">Ride interrupted</p><p className="mt-3 text-sm leading-6 text-red-900">This ride ended because the system could not confirm that it was still continuing. Last known measurements are shown for context only; no final fare or payment was verified.</p></section> : null}
      {ride?.status === "COMPLETED" ? <section className="mt-6"><div className="rounded-2xl border border-slate-200 p-4"><p className="mb-3 text-sm text-slate-600">{formatRecordTime(ride.completedAt, ride.createdAt)}</p><RideMeter publicId={ride.publicId} durationSeconds={ride.durationSeconds} distanceMeters={ride.distanceMeters} fareCents={ride.fareCents} completed /><div className="mt-4"><RideMap points={ride.points} /></div></div>{ride.settlementMethod === "PAYID" && ride.driverPayId ? <section className="mt-5 rounded-xl border border-slate-200 bg-white p-4"><h2 className="font-semibold text-slate-950">Banking app details</h2><p className="mt-2 text-sm leading-6 text-slate-600">Copy each value into your banking app.</p><CopyRow label="Driver PayID" value={ride.driverPayId} onCopy={() => copyText(ride.driverPayId!, "Driver PayID")} /><CopyRow label="Amount" value={formatFare(ride.fareCents)} onCopy={() => copyText(formatFare(ride.fareCents), "Amount")} /><CopyRow label="Description" value="Lime Wheels ride" onCopy={() => copyText("Lime Wheels ride", "Description")} /><CopyRow label="Reference" value={completedReference} onCopy={() => copyText(completedReference, "Reference")} /></section> : null}</section> : null}
      {ride?.status === "READY" && ride.pairingStatus !== "PENDING" && ride.pairingStatus !== "PAIRED" ? <button className="mt-5 w-full text-sm font-medium text-slate-600 underline underline-offset-4" disabled={busy} onClick={regenerate}>QR not visible? Generate a new one</button> : null}
      {message ? <p className="mt-4 text-sm text-emerald-700">{message}</p> : null}
      {error ? <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm leading-6 text-red-800">{error}</p> : null}
      {copyMessage ? <div role="status" aria-live="polite" className="fixed left-1/2 top-1/2 z-[2000] inline-flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 items-center gap-3 rounded-xl bg-slate-950 py-3 pl-4 pr-2 text-sm font-medium text-white shadow-lg"><span className="min-w-0 truncate">{copyMessage}</span><button className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-300 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white" aria-label="Dismiss copy confirmation" onClick={() => { if (copyToastTimer.current != null) window.clearTimeout(copyToastTimer.current); setCopyMessage(null); }}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4"><path d="m6 6 12 12M18 6 6 18" strokeLinecap="round" /></svg></button></div> : null}
    </CorridorShell>
  );
}

function riderHeader(ride: Ride | null) {
  if (!ride || (ride.status === "READY" && ride.pairingStatus === "UNPAIRED")) return { title: "Show your QR", description: "Ask a driver going your way, then show them this code." };
  if (ride.pairingStatus === "PENDING") return { title: "Confirm your driver", description: "Enter the code the driver shows you." };
  if (ride.status === "READY" && ride.pairingStatus === "PAIRED") return { title: "Driver paired", description: "Your driver can now begin the ride." };
  if (ride.status === "ACTIVE") return { title: "Ride in progress", description: null };
  if (ride.status === "COMPLETED") return { title: "Ride complete", description: null };
  if (ride.status === "EXPIRED") return { title: "Ride expired", description: "This ride was not started in time. Return Home to begin a new ride." };
  return { title: "Ride interrupted", description: "Lime Wheels could not verify that this ride continued." };
}

function CopyRow({ label, value, onCopy }: { label: string; value: string; onCopy: () => void }) {
  return <div className="mt-3 flex items-center gap-2"><div className="min-w-0 flex-1"><p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">{label}</p><p className="mt-1 break-all text-sm text-slate-800">{value}</p></div><button className="min-h-10 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-800" onClick={onCopy}>COPY</button></div>;
}

function formatFare(cents: number | null) {
  return cents == null ? "—" : `A$${(cents / 100).toFixed(2)}`;
}

function formatRecordTime(completedAt: string | null, createdAt: string) {
  const date = new Date(completedAt ?? createdAt);
  return Number.isNaN(date.getTime()) ? "date unavailable" : date.toLocaleString();
}
