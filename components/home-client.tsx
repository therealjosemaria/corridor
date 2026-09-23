"use client";

import { useState } from "react";
import { ApiError, corridorApi } from "@/lib/api-client";

type CreateResponse = { sessionToken?: string; ride: { publicId: string; qrUrl: string | null } };

export default function HomeClient() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function begin() {
    setBusy(true);
    setError(null);
    try {
      const result = await corridorApi<CreateResponse>("/api/rides", { method: "POST" });
      if (!result.ride.qrUrl) throw new Error("QR_NOT_CREATED");
      sessionStorage.setItem(`corridor:qr:${result.ride.publicId}`, result.ride.qrUrl);
      window.location.assign(`/ride/${encodeURIComponent(result.ride.publicId)}`);
    } catch (reason) {
      setError(reason instanceof ApiError && reason.code === "SERVICE_UNAVAILABLE" ? "CORRIDOR is temporarily unavailable. Please try again shortly." : "We could not start a ride. Please try again.");
      setBusy(false);
    }
  }

  return (
    <>
      <p className="text-sm font-medium uppercase tracking-[0.18em] text-blue-700">Same direction rides</p>
      <h1 className="mt-4 text-4xl font-semibold leading-tight tracking-tight">Need a ride going your way?</h1>
      <p className="mt-5 text-base leading-7 text-slate-600">Create a ride, show the QR to a willing driver, and confirm the short code they give you.</p>
      <button className="mt-8 min-h-14 w-full rounded-xl bg-slate-950 px-5 text-base font-semibold text-white transition hover:bg-slate-800 disabled:cursor-wait disabled:opacity-60" disabled={busy} onClick={begin}>
        {busy ? "Preparing…" : "BEGIN RIDE"}
      </button>
      {error ? <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm leading-6 text-red-800">{error}</p> : null}
      <a className="mt-8 block text-center text-sm font-medium text-slate-600 underline underline-offset-4" href="/help">How it works</a>
    </>
  );
}
