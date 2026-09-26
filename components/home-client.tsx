"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ApiError, corridorApi } from "@/lib/api-client";

type CreateResponse = { sessionToken?: string; existing: boolean; ride: { publicId: string; qrUrl: string | null } };
type ExistingRide = { publicId: string; status: "READY" | "ACTIVE" | "COMPLETED" | "INTERRUPTED" | "EXPIRED" };
type ExistingDriverRide = { publicId: string; status: "READY" | "ACTIVE" } | null;
const SERVICE_UNAVAILABLE_MESSAGE = "Lime Wheels is temporarily unavailable. Please try again shortly.";

export default function HomeClient() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [existingRide, setExistingRide] = useState<ExistingRide | null>(null);
  const [existingDriverRide, setExistingDriverRide] = useState<ExistingDriverRide>(null);
  const [serviceAvailable, setServiceAvailable] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    const checkHealth = async () => {
      try {
        await corridorApi<{ status: string }>("/api/health");
        if (active) {
          setServiceAvailable(true);
          setError((current) => current === SERVICE_UNAVAILABLE_MESSAGE ? null : current);
        }
      } catch {
        if (active) {
          setServiceAvailable(false);
          setError(SERVICE_UNAVAILABLE_MESSAGE);
        }
      }
    };
    void checkHealth();
    const timer = window.setInterval(() => void checkHealth(), 10000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    void corridorApi<{ rides: ExistingRide[] }>("/api/rides/history")
      .then((result) => setExistingRide(result.rides.find((ride) => ride.status === "READY" || ride.status === "ACTIVE") ?? null))
      .catch(() => undefined);
    void corridorApi<{ ride: ExistingDriverRide }>("/api/rides/driver-active")
      .then((result) => setExistingDriverRide(result.ride))
      .catch(() => undefined);
  }, []);

  async function begin() {
    setBusy(true);
    setError(null);
    try {
      if (existingRide) {
        window.location.assign(`/ride/${encodeURIComponent(existingRide.publicId)}`);
        return;
      }
      const result = await corridorApi<CreateResponse>("/api/rides", { method: "POST" });
      if (result.ride.qrUrl) localStorage.setItem(`corridor:qr:${result.ride.publicId}`, result.ride.qrUrl);
      window.location.assign(`/ride/${encodeURIComponent(result.ride.publicId)}`);
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === "SERVICE_UNAVAILABLE") {
        setServiceAvailable(false);
        setError(SERVICE_UNAVAILABLE_MESSAGE);
      } else {
        setError("We could not start a ride. Please try again.");
      }
      setBusy(false);
    }
  }

  return (
    <section className={existingRide ? "pt-16 text-center sm:pt-20" : "flex min-h-[72svh] flex-col justify-center pb-16 text-center sm:min-h-[64vh] sm:pb-20"}>
      <h1 className="text-[clamp(3.75rem,17vw,5.5rem)] font-semibold leading-[0.96] tracking-[-0.045em] sm:text-5xl sm:leading-[1.05] sm:tracking-tight md:text-6xl">Hop in, share the ride.</h1>
      {!existingRide ? <button className="mt-8 min-h-14 w-full rounded-xl bg-slate-950 px-5 text-base font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50" disabled={busy || serviceAvailable !== true} onClick={begin}>
        {busy ? "Preparing…" : serviceAvailable === null ? "Checking connection…" : "BEGIN RIDE"}
      </button> : null}
      {existingRide ? <Link className="mt-4 block rounded-xl border border-blue-200 bg-blue-50 p-4 text-center text-sm font-semibold text-blue-900" href={`/ride/${encodeURIComponent(existingRide.publicId)}`}>Continue current ride · {existingRide.publicId}</Link> : null}
      {existingDriverRide ? <Link className="mt-4 block rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-center text-sm font-semibold text-emerald-900" href={`/join/${encodeURIComponent(existingDriverRide.publicId)}`}>Continue active driver ride · {existingDriverRide.publicId}</Link> : null}
      {error ? <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm leading-6 text-red-800">{error}</p> : null}
    </section>
  );
}
