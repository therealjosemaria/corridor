"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import CorridorShell from "@/components/corridor-shell";
import { useLiveDuration } from "@/components/use-live-duration";
import { ApiError, corridorApi } from "@/lib/api-client";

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
};

export default function DriverJoinClient({ publicId, token }: { publicId: string; token: string }) {
  const router = useRouter();
  const [ride, setRide] = useState<Ride | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [driverSessionReady, setDriverSessionReady] = useState(false);
  const [connectionHealthy, setConnectionHealthy] = useState(true);
  const displayDuration = useLiveDuration(ride?.startedAt ?? null, ride?.durationSeconds ?? 0, ride?.status === "ACTIVE" && connectionHealthy);

  useEffect(() => {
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
    void corridorApi<{ pairingCode: string }>(`/api/rides/${encodeURIComponent(publicId)}/join?token=${encodeURIComponent(token)}`, { method: "POST" })
      .then((result) => {
        if (!active) return;
        setCode(result.pairingCode);
        sessionStorage.setItem(`corridor:joined:${publicId}`, result.pairingCode);
        setDriverSessionReady(true);
      })
      .catch((reason) => {
        if (!active) return;
        setError(reason instanceof ApiError && reason.code === "SERVICE_UNAVAILABLE" ? "CORRIDOR is temporarily unavailable. Please try again shortly." : "This ride QR is expired or already in use.");
      });
    return () => {
      active = false;
    };
  }, [publicId, token]);

  const refresh = useCallback(async () => {
    try {
      const result = await corridorApi<{ ride: Ride }>(`/api/rides/${encodeURIComponent(publicId)}`);
      setRide(result.ride);
      setError(null);
      setConnectionHealthy(true);
    } catch (reason) {
      setConnectionHealthy(false);
      setError(reason instanceof ApiError && reason.code === "SERVICE_UNAVAILABLE" ? "Connection interrupted. Reconnecting…" : "This ride is not available.");
    }
  }, [publicId]);

  useEffect(() => {
    if (!driverSessionReady) return;
    void refresh();
    const timer = window.setInterval(() => void refresh(), 3000);
    return () => window.clearInterval(timer);
  }, [driverSessionReady, refresh]);

  useEffect(() => {
    if (ride?.status === "COMPLETED") router.replace("/driver/trips");
  }, [ride?.status, router]);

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

  async function submitFeedback() {
    setFeedbackBusy(true);
    setFeedbackMessage(null);
    try {
      await corridorApi(`/api/rides/${encodeURIComponent(publicId)}/feedback`, { method: "POST", body: JSON.stringify({ message: feedback }) });
      setFeedback("");
      setFeedbackMessage("Thank you. Your message has been recorded.");
      await refresh();
    } catch (reason) {
      setFeedbackMessage(reason instanceof ApiError && reason.code === "SERVICE_UNAVAILABLE" ? "CORRIDOR is unavailable. Please try again when the connection returns." : "We could not record that message.");
    } finally {
      setFeedbackBusy(false);
    }
  }

  const header = driverHeader(ride);
  // Show the code immediately after the join write succeeds, before the first
  // status read returns. It disappears as soon as server state says PAIRED.
  const waitingForCode = ride?.pairingStatus === "PENDING" || (ride == null && driverSessionReady && code != null);

  return (
    <CorridorShell>
      <p className="text-sm font-medium uppercase tracking-[0.18em] text-blue-700">Driver</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">{header.title}</h1>
      {header.description ? <p className="mt-3 text-sm leading-6 text-slate-600">{header.description}</p> : null}
      {code && waitingForCode ? <div className="mt-8 rounded-2xl bg-slate-950 p-7 text-center text-white"><p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-300">Tell the rider</p><p className="mt-3 text-6xl font-semibold tracking-[0.28em]">{code}</p></div> : null}
      {ride?.pairingStatus === "PAIRED" && ride.status === "READY" ? <button className="mt-8 min-h-14 w-full rounded-xl bg-slate-950 px-5 text-base font-semibold text-white disabled:opacity-50" disabled={busy} onClick={begin}>{busy ? "Starting…" : "BEGIN RIDE"}</button> : null}
      {waitingForCode ? <p className="mt-6 rounded-xl bg-amber-50 p-4 text-sm leading-6 text-amber-900">Waiting for the rider to confirm the code.</p> : null}
      {ride?.status === "ACTIVE" ? <section className="mt-6"><div className="rounded-2xl bg-slate-950 p-5 text-white"><p className={`text-xs font-semibold uppercase tracking-[0.16em] ${connectionHealthy ? "text-emerald-300" : "text-amber-300"}`}>{connectionHealthy ? "Ride in progress" : "Last known reading"}</p><div className="mt-5 grid grid-cols-3 gap-3 text-center"><Metric value={formatDuration(displayDuration)} label="time" /><Metric value={(ride.distanceMeters / 1000).toFixed(2)} label="km" /><Metric value={formatFare(ride.fareCents)} label="fare" /></div><p className="mt-5 text-center text-xs leading-5 text-slate-400">{connectionHealthy ? "This is the current calculated fare. CORRIDOR does not process payment." : "Trying to reconnect. These readings will not update until CORRIDOR responds."}</p></div><div className="mt-4"><RideMap points={ride.points} /></div></section> : null}
      {ride?.status === "INTERRUPTED" ? <section className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-5"><p className="text-sm font-semibold uppercase tracking-[0.16em] text-red-700">Trip interrupted</p><p className="mt-3 text-sm leading-6 text-red-900">This failure has been recorded. CORRIDOR will look into it immediately. Sorry for the inconvenience.</p>{ride.feedbackSubmitted ? <p className="mt-4 text-sm font-medium text-red-800">Your message has already been recorded. Thank you.</p> : <><p className="mt-4 text-sm leading-6 text-red-900">Would you like to tell us what happened? Your message may help us find the solution faster.</p><textarea className="mt-4 min-h-28 w-full rounded-xl border border-red-200 bg-white p-3 text-sm" maxLength={300} placeholder="Optional message (300 characters maximum)" value={feedback} onChange={(event) => setFeedback(event.target.value)} /><p className="mt-2 text-right text-xs text-red-700">{feedback.length}/300</p><button className="mt-3 min-h-12 w-full rounded-xl bg-red-700 px-4 text-sm font-semibold text-white disabled:opacity-50" disabled={feedbackBusy || !feedback.trim()} onClick={submitFeedback}>{feedbackBusy ? "Recording…" : "SUBMIT MESSAGE"}</button>{feedbackMessage ? <p className="mt-3 text-sm text-red-800">{feedbackMessage}</p> : null}</>}</section> : null}
      {error ? <p className="mt-6 rounded-lg bg-red-50 p-3 text-sm leading-6 text-red-800">{error}</p> : null}
    </CorridorShell>
  );
}

function driverHeader(ride: Ride | null) {
  if (!ride || ride.pairingStatus === "PENDING") return { title: "Confirm the rider", description: "Tell them the code below. They will enter it to confirm this pairing." };
  if (ride.status === "READY" && ride.pairingStatus === "PAIRED") return { title: "You are paired", description: "The rider confirmed you. Begin only when it is safe to drive." };
  if (ride.status === "ACTIVE") return { title: "Ride in progress", description: "The rider's phone records the journey. Your meter and map follow it live." };
  return { title: "Trip interrupted", description: "CORRIDOR could not confirm that this trip continued." };
}

function Metric({ value, label }: { value: string; label: string }) {
  return <div><p className="text-2xl font-semibold tabular-nums">{value}</p><p className="mt-1 text-xs text-slate-400">{label}</p></div>;
}

function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60).toString().padStart(2, "0");
  const remainder = (seconds % 60).toString().padStart(2, "0");
  return `${minutes}:${remainder}`;
}

function formatFare(cents: number | null) {
  return cents == null ? "—" : `A$${(cents / 100).toFixed(2)}`;
}
