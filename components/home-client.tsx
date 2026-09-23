"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ApiError, corridorApi } from "@/lib/api-client";

type CreateResponse = { sessionToken?: string; existing: boolean; ride: { publicId: string; qrUrl: string | null } };
type ExistingRide = { publicId: string; status: "READY" | "ACTIVE" | "COMPLETED" | "INTERRUPTED" | "EXPIRED" };
type ExistingDriverRide = { publicId: string; status: "READY" | "ACTIVE" } | null;

export default function HomeClient() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [existingRide, setExistingRide] = useState<ExistingRide | null>(null);
  const [existingDriverRide, setExistingDriverRide] = useState<ExistingDriverRide>(null);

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
      setError(reason instanceof ApiError && reason.code === "SERVICE_UNAVAILABLE" ? "CORRIDOR is temporarily unavailable. Please try again shortly." : "We could not start a ride. Please try again.");
      setBusy(false);
    }
  }

  return (
    <>
      <p className="text-sm font-medium uppercase tracking-[0.18em] text-blue-700">Same direction rides</p>
      <h1 className="mt-4 text-4xl font-semibold leading-tight tracking-tight">Hop in and pay for the lift.</h1>
      <p className="mt-5 text-base leading-7 text-slate-600">Show the QR to a willing driver, then confirm the short code they give you.</p>
      <button className="mt-8 min-h-14 w-full rounded-xl bg-slate-950 px-5 text-base font-semibold text-white transition hover:bg-slate-800 disabled:cursor-wait disabled:opacity-60" disabled={busy} onClick={begin}>
        {busy ? "Preparing…" : existingRide ? "CONTINUE RIDE" : "BEGIN RIDE"}
      </button>
      {existingRide ? <Link className="mt-4 block rounded-xl border border-blue-200 bg-blue-50 p-4 text-center text-sm font-semibold text-blue-900" href={`/ride/${encodeURIComponent(existingRide.publicId)}`}>Continue current ride · {existingRide.publicId}</Link> : null}
      {existingDriverRide ? <Link className="mt-4 block rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-center text-sm font-semibold text-emerald-900" href={`/join/${encodeURIComponent(existingDriverRide.publicId)}`}>Continue active driver ride · {existingDriverRide.publicId}</Link> : null}
      {error ? <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm leading-6 text-red-800">{error}</p> : null}
      <div className="mt-8 flex justify-center gap-5 text-center text-sm font-medium text-slate-600">
        <a className="underline underline-offset-4" href="/help">How it works</a>
        <a className="underline underline-offset-4" href="/admin">Admin login</a>
      </div>
    </>
  );
}
