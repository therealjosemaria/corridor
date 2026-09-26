"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import CorridorShell from "@/components/corridor-shell";
import RideMeter from "@/components/ride-meter";
import PairingExpiry from "@/components/pairing-expiry";
import RoleMarker from "@/components/role-marker";
import { useLiveDuration } from "@/components/use-live-duration";
import { ApiError, corridorApi } from "@/lib/api-client";
import { acknowledgeGpsSample, clearRideGpsOutbox, markGpsSampleForRetry, pendingGpsSamples, queueGpsSample, type QueuedGpsSample } from "@/lib/gps-outbox";

const RideMap = dynamic(() => import("@/components/ride-map"), {
  ssr: false,
  loading: () => <div className="h-52 animate-pulse rounded-2xl bg-slate-100" />,
});

type Ride = {
  status: "READY" | "ACTIVE" | "COMPLETED" | "INTERRUPTED" | "EXPIRED";
  pairingStatus: "UNPAIRED" | "PENDING" | "PAIRED" | "EXPIRED" | "INVALIDATED";
  startedAt: string | null;
  durationSeconds: number;
  distanceMeters: number;
  fareCents: number | null;
  feedbackSubmitted: boolean;
  points: Array<{ latitude: number; longitude: number; accuracyMeters: number | null; speedMps: number | null; recordedAt: string }>;
  gpsReadiness: { rider: boolean; driver: boolean };
  pairingExpiresAt: string | null;
};

export default function DriverJoinClient({ publicId, token, handoff = "" }: { publicId: string; token: string; handoff?: string }) {
  const router = useRouter();
  const [ride, setRide] = useState<Ride | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [paymentDetailsConfirmed, setPaymentDetailsConfirmed] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [driverSessionReady, setDriverSessionReady] = useState(false);
  const [connectionHealthy, setConnectionHealthy] = useState(true);
  const [gpsCheckMessage, setGpsCheckMessage] = useState<string | null>(null);
  const [gpsCheckInFlight, setGpsCheckInFlight] = useState(false);
  const [handoffBusy, setHandoffBusy] = useState(false);
  const [handoffMessage, setHandoffMessage] = useState<string | null>(null);
  const [codeExpiresAt, setCodeExpiresAt] = useState<string | null>(null);
  const driverGpsAttempted = useRef(false);
  const pairingStatusRef = useRef<Ride["pairingStatus"] | null>(null);
  const [pairingCancelled, setPairingCancelled] = useState(false);
  const displayDuration = useLiveDuration(ride?.startedAt ?? null, ride?.durationSeconds ?? 0, ride?.status === "ACTIVE" && connectionHealthy);

  useEffect(() => {
    if (handoff) {
      let active = true;
      void corridorApi<{ sessionToken: string }>(`/api/rides/${encodeURIComponent(publicId)}/driver-handoff/accept`, { method: "POST", body: JSON.stringify({ token: handoff }) })
        .then(() => { if (active) setDriverSessionReady(true); })
        .catch(() => { if (active) setError("This browser-transfer link is expired or already used."); });
      return () => { active = false; };
    }
    const joinedCode = sessionStorage.getItem(`corridor:joined:${publicId}`);
    if (joinedCode) {
      setCode(joinedCode);
      setDriverSessionReady(true);
      return;
    }
    if (!token) {
      setError("This driver session is no longer available.");
      return;
    }
    let active = true;
    void corridorApi<{ pairingCode: string; codeExpiresAt: string }>(`/api/rides/${encodeURIComponent(publicId)}/join?token=${encodeURIComponent(token)}`, { method: "POST" })
      .then((result) => {
        if (!active) return;
        setCode(result.pairingCode);
        setCodeExpiresAt(result.codeExpiresAt);
        pairingStatusRef.current = "PENDING";
        sessionStorage.setItem(`corridor:joined:${publicId}`, result.pairingCode);
        setDriverSessionReady(true);
      })
      .catch((reason) => {
        if (!active) return;
        setError(reason instanceof ApiError && reason.code === "SERVICE_UNAVAILABLE" ? "Lime Wheels is temporarily unavailable. Please try again shortly." : "This ride QR is expired or already in use.");
      });
    return () => {
      active = false;
    };
  }, [handoff, publicId, token]);

  const refresh = useCallback(async () => {
    try {
      const result = await corridorApi<{ ride: Ride }>(`/api/rides/${encodeURIComponent(publicId)}`);
      setRide(result.ride);
      pairingStatusRef.current = result.ride.pairingStatus;
      setError(null);
      setConnectionHealthy(true);
      window.dispatchEvent(new Event("corridor-api-available"));
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === "SERVICE_UNAVAILABLE") {
        setConnectionHealthy(false);
        setError("Connection interrupted. Reconnecting…");
      } else if (pairingStatusRef.current === "PENDING" || pairingStatusRef.current === "PAIRED") {
        setRide(null);
        setCode(null);
        setCodeExpiresAt(null);
        sessionStorage.removeItem(`corridor:joined:${publicId}`);
        setPairingCancelled(true);
        setConnectionHealthy(true);
        setError(null);
      } else {
        setConnectionHealthy(false);
        setError("This driver session is no longer available.");
      }
    }
  }, [publicId]);

  useEffect(() => {
    if (!driverSessionReady || pairingCancelled) return;
    void refresh();
    const timer = window.setInterval(() => void refresh(), 3000);
    return () => window.clearInterval(timer);
  }, [driverSessionReady, pairingCancelled, refresh]);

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
    if (ride?.status !== "READY" || ride.pairingStatus !== "PAIRED" || ride.gpsReadiness.driver || driverGpsAttempted.current) return;
    driverGpsAttempted.current = true;
    void requestRideGps();
  }, [requestRideGps, ride?.gpsReadiness.driver, ride?.pairingStatus, ride?.status]);

  useEffect(() => {
    if (ride?.status !== "ACTIVE" || !navigator.geolocation) return;
    let active = true;
    let uploading = false;
    let flushing = false;
    const options = { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 };
    const send = async (sample: QueuedGpsSample, source: "DIRECT" | "INDEXEDDB") => {
      if (uploading) return false;
      uploading = true;
      try {
        await corridorApi(`/api/rides/${encodeURIComponent(publicId)}/location`, { method: "POST", body: JSON.stringify({ clientSampleId: sample.clientSampleId, latitude: sample.latitude, longitude: sample.longitude, accuracyMeters: sample.accuracyMeters, speedMps: sample.speedMps, recordedAt: sample.recordedAt, source }) });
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
        for (const sample of await pendingGpsSamples(publicId, "DRIVER")) {
          const source = recoveredBatch || sample.attempts > 0 ? "INDEXEDDB" : "DIRECT";
          if (!await send(sample, source)) break;
          if (source === "INDEXEDDB") recoveredBatch = true;
        }
      } finally {
        flushing = false;
      }
    };
    const queueAndFlush = (position: GeolocationPosition) => {
      const sample = { publicId, role: "DRIVER" as const, clientSampleId: crypto.randomUUID(), latitude: position.coords.latitude, longitude: position.coords.longitude, accuracyMeters: Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : null, speedMps: position.coords.speed == null || !Number.isFinite(position.coords.speed) ? null : Math.max(0, position.coords.speed), recordedAt: new Date(position.timestamp).toISOString() };
      void queueGpsSample(sample)
        .then(() => flush())
        .catch(() => {
          if (active) setError("GPS could not be saved locally; retrying when possible.");
          void send({ ...sample, id: crypto.randomUUID(), queuedAt: new Date().toISOString(), attempts: 0 }, "DIRECT");
        });
    };
    // A scheduled slot requests a fresh fix itself. A watch callback is not a
    // reliable clock on mobile browsers and previously made slots disappear.
    const captureSlot = () => navigator.geolocation.getCurrentPosition((position) => {
      if (active) queueAndFlush(position);
    }, () => undefined, options);
    captureSlot();
    const cycleMs = 20_000;
    const offsetMs = 10_000;
    const startedAt = new Date(ride.startedAt ?? Date.now()).getTime();
    const phase = ((Date.now() - startedAt) % cycleMs + cycleMs) % cycleMs;
    let delay = (offsetMs - phase + cycleMs) % cycleMs;
    if (delay < 250) delay += cycleMs;
    let repeatingTimer: number | null = null;
    const firstTimer = window.setTimeout(() => {
      captureSlot();
      repeatingTimer = window.setInterval(captureSlot, cycleMs);
    }, delay);
    const onOnline = () => { void flush(); };
    window.addEventListener("online", onOnline);
    window.addEventListener("corridor-api-available", onOnline);
    return () => { active = false; window.clearTimeout(firstTimer); if (repeatingTimer != null) window.clearInterval(repeatingTimer); window.removeEventListener("online", onOnline); window.removeEventListener("corridor-api-available", onOnline); };
  }, [publicId, refresh, ride?.startedAt, ride?.status]);

  useEffect(() => {
    const status = ride?.status;
    if (status && ["COMPLETED", "INTERRUPTED", "EXPIRED"].includes(status)) void clearRideGpsOutbox(publicId, "DRIVER").catch(() => undefined);
  }, [publicId, ride?.status]);

  useEffect(() => {
    if (ride?.status === "COMPLETED") router.replace("/history");
  }, [ride?.status, router]);

  async function begin() {
    setBusy(true);
    try {
      await corridorApi(`/api/rides/${encodeURIComponent(publicId)}/begin`, { method: "POST" });
      await refresh();
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === "GPS_READINESS_REQUIRED_DRIVER") setError("Your fresh location check is required before the ride can begin. Check location again.");
      else if (reason instanceof ApiError && reason.code === "GPS_READINESS_REQUIRED_RIDER") setError("The rider needs to complete a fresh location check before the ride can begin.");
      else if (reason instanceof ApiError && reason.code === "GPS_READINESS_REQUIRED_RIDER_DRIVER") setError("Both phones need to complete a fresh location check before the ride can begin.");
      else if (reason instanceof ApiError && reason.code === "GPS_PROXIMITY_REQUIRED") setError("The rider and driver are more than 250 m apart. Move closer, then check location again.");
      else if (reason instanceof ApiError && reason.code === "RIDE_BEGIN_CONFLICT") setError("The ride state changed before it could begin. The page will refresh now.");
      else if (reason instanceof ApiError && reason.code === "SERVICE_UNAVAILABLE") setError("Lime Wheels is temporarily unavailable. Please try again shortly.");
      else setError(`The ride could not begin${reason instanceof ApiError ? ` (${reason.code})` : ""}. Please try again.`);
    } finally {
      setBusy(false);
    }
  }

  async function finalizeAsDriver() {
    setBusy(true);
    setError(null);
    try {
      await corridorApi(`/api/rides/${encodeURIComponent(publicId)}/driver-finalize`, { method: "POST" });
      router.replace("/history");
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === "RECOVERY_REQUIRED") setError("The rider needs to confirm the ride status before it can be finalized.");
      else if (reason instanceof ApiError && reason.code === "SERVICE_UNAVAILABLE") setError("Lime Wheels is temporarily unavailable. Please try again shortly.");
      else setError("We could not finalize the ride. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function copyBrowserTransferLink() {
    setHandoffBusy(true);
    setHandoffMessage(null);
    try {
      const result = await corridorApi<{ url: string }>(`/api/rides/${encodeURIComponent(publicId)}/driver-handoff`, { method: "POST" });
      try {
        await navigator.clipboard.writeText(result.url);
        setHandoffMessage("Driver link copied. Paste it into the other browser within five minutes.");
      } catch {
        setHandoffMessage(`Copy this link into the other browser: ${result.url}`);
      }
    } catch {
      setHandoffMessage("We could not create a browser-transfer link. Try again.");
    } finally {
      setHandoffBusy(false);
    }
  }

  async function submitFeedback() {
    setFeedbackBusy(true);
    setFeedbackMessage(null);
    try {
      await corridorApi(`/api/rides/${encodeURIComponent(publicId)}/feedback`, { method: "POST", body: JSON.stringify({ message: feedback }) });
      setFeedback("");
      setFeedbackMessage("Thank you. Your message has been recorded.");
      await refresh();
    } catch (reason) {
      setFeedbackMessage(reason instanceof ApiError && reason.code === "SERVICE_UNAVAILABLE" ? "Lime Wheels is unavailable. Please try again when the connection returns." : "We could not record that message.");
    } finally {
      setFeedbackBusy(false);
    }
  }

  const header = driverHeader(ride);
  // Show the code immediately after the join write succeeds, before the first
  // status read returns. It disappears as soon as server state says PAIRED.
  const waitingForCode = !pairingCancelled && (ride?.pairingStatus === "PENDING" || (ride == null && driverSessionReady && code != null));

  return (
    <CorridorShell>
      <RoleMarker role="DRIVER" />
      {pairingCancelled ? <section className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-5"><h1 className="text-lg font-semibold">Pairing cancelled</h1><p className="mt-2 text-sm leading-6 text-slate-600">The rider cancelled this pairing. They may show a new QR if they still want to travel with you.</p></section> : null}
      {ride?.status !== "ACTIVE" && !waitingForCode && !pairingCancelled && !(ride?.status === "READY" && ride.pairingStatus === "PAIRED") ? <><h1 className="mt-3 text-3xl font-semibold tracking-tight">{header.title}</h1>{header.description ? <p className="mt-3 text-sm leading-6 text-slate-600">{header.description}</p> : null}</> : null}
      {code && waitingForCode ? <section className="mt-6 rounded-2xl bg-slate-100 p-5"><h1 className="text-lg font-semibold">Tell the rider the code</h1><p className="mt-2 text-sm leading-6 text-slate-600">They should enter the four-digit code shown below.</p><div className="mt-5 rounded-xl bg-slate-950 p-5 text-center text-white"><p className="text-5xl font-semibold tracking-[0.28em]">{code}</p></div><PairingExpiry expiresAt={ride?.pairingExpiresAt ?? codeExpiresAt} /></section> : null}
      {ride?.pairingStatus === "PAIRED" && ride.status === "READY" ? <section className="mt-6"><p className={`rounded-xl p-4 text-sm font-medium ${ride.gpsReadiness.driver && ride.gpsReadiness.rider ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`}>{ride.gpsReadiness.driver ? ride.gpsReadiness.rider ? "Pairing complete. Begin only when it is safe to drive." : "Your location is ready. Waiting for the rider." : gpsCheckMessage ?? "Checking location automatically…"}</p>{(!ride.gpsReadiness.driver || error?.includes("more than 250 m")) && !gpsCheckInFlight ? <button className="mt-3 min-h-11 rounded-xl border border-amber-700 px-4 text-sm font-semibold text-amber-900" onClick={() => { driverGpsAttempted.current = true; void requestRideGps(); }}>CHECK LOCATION</button> : null}<button className="mt-3 min-h-14 w-full rounded-xl bg-slate-950 px-5 text-base font-semibold text-white disabled:opacity-50" disabled={busy || !ride.gpsReadiness.driver || !ride.gpsReadiness.rider} onClick={begin}>{busy ? "Starting…" : "BEGIN RIDE"}</button></section> : null}
      {ride?.pairingStatus === "PAIRED" && ride.status === "READY" && (!ride.gpsReadiness.driver || !ride.gpsReadiness.rider) ? <section className="mt-5"><button className="min-h-11 text-sm font-medium text-slate-600 underline underline-offset-4 disabled:opacity-50" disabled={handoffBusy} onClick={copyBrowserTransferLink}>{handoffBusy ? "Creating browser link…" : "Use another browser? Copy driver link"}</button>{handoffMessage ? <p className="mt-2 break-all text-sm leading-6 text-slate-600">{handoffMessage}</p> : null}</section> : null}
      {waitingForCode ? <p className="mt-4 rounded-xl bg-amber-50 p-4 text-sm leading-6 text-amber-900">Waiting for the rider to confirm the code.</p> : null}
      {ride?.status === "ACTIVE" ? <section className="mt-6"><RideMeter publicId={publicId} durationSeconds={displayDuration} distanceMeters={ride.distanceMeters} fareCents={ride.fareCents} connectionHealthy={connectionHealthy} /><div className="mt-4"><RideMap points={ride.points} /></div><section className="mt-5 rounded-2xl border border-slate-200 p-5"><h2 className="text-lg font-semibold">Finalize ride</h2><label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl bg-slate-50 p-3 text-sm leading-5 text-slate-700"><input className="mt-0.5 h-5 w-5 shrink-0 accent-blue-700" type="checkbox" checked={paymentDetailsConfirmed} onChange={(event) => setPaymentDetailsConfirmed(event.target.checked)} /><span>I have checked that the rider has my payment details.</span></label><button className="mt-5 min-h-14 w-full rounded-xl bg-blue-700 px-5 font-semibold text-white disabled:opacity-50" disabled={busy || !connectionHealthy || !paymentDetailsConfirmed} onClick={finalizeAsDriver}>{busy ? "Finalizing…" : "FINALIZE RIDE"}</button>{!connectionHealthy ? <p className="mt-3 text-sm text-red-800">Connection interrupted. Finalizing will be available when Lime Wheels reconnects.</p> : null}</section></section> : null}
      {ride?.status === "INTERRUPTED" ? <section className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-5"><p className="text-sm font-semibold uppercase tracking-[0.16em] text-red-700">Trip interrupted</p><p className="mt-3 text-sm leading-6 text-red-900">This failure has been recorded. Lime Wheels will look into it immediately. Sorry for the inconvenience.</p>{ride.feedbackSubmitted ? <p className="mt-4 text-sm font-medium text-red-800">Your message has already been recorded. Thank you.</p> : <><p className="mt-4 text-sm leading-6 text-red-900">Would you like to tell us what happened? Your message may help us find the solution faster.</p><textarea className="mt-4 min-h-28 w-full rounded-xl border border-red-200 bg-white p-3 text-sm" maxLength={300} placeholder="Optional message (300 characters maximum)" value={feedback} onChange={(event) => setFeedback(event.target.value)} /><p className="mt-2 text-right text-xs text-red-700">{feedback.length}/300</p><button className="mt-3 min-h-12 w-full rounded-xl bg-red-700 px-4 text-sm font-semibold text-white disabled:opacity-50" disabled={feedbackBusy || !feedback.trim()} onClick={submitFeedback}>{feedbackBusy ? "Recording…" : "SUBMIT MESSAGE"}</button>{feedbackMessage ? <p className="mt-3 text-sm text-red-800">{feedbackMessage}</p> : null}</>}</section> : null}
      {error ? <p className="mt-6 rounded-lg bg-red-50 p-3 text-sm leading-6 text-red-800">{error}</p> : null}
    </CorridorShell>
  );
}

function driverHeader(ride: Ride | null) {
  if (!ride || ride.pairingStatus === "PENDING") return { title: "Confirm the rider", description: "Tell them the code below. They will enter it to confirm this pairing." };
  if (ride.status === "READY" && ride.pairingStatus === "PAIRED") return { title: "You are paired", description: "The rider confirmed you. Begin only when it is safe to drive." };
  if (ride.status === "ACTIVE") return { title: "Ride in progress", description: null };
  if (ride.status === "COMPLETED") return { title: "Ride complete", description: null };
  return { title: "Trip interrupted", description: "Lime Wheels could not confirm that this trip continued." };
}
