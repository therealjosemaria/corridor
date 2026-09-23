"use client";

import { useCallback, useEffect, useState } from "react";
import CorridorShell from "@/components/corridor-shell";
import { ApiError, corridorApi } from "@/lib/api-client";

type Summary = { activeNow: number; readyNow: number; ridesToday: number; distanceTodayMeters: number; faresCalculatedTodayCents: number };
type Report = { publicId: string; status: string; pairingStatus: string; createdAt: string; startedAt: string | null; completedAt: string | null; lastActivityAt: string; lastLocationAt: string | null; durationSeconds: number; distanceMeters: number; fareCents: number | null; pointCount: number; interruptionReason: string | null };
type Dashboard = { summary: Summary; activeRides: Report[]; reports: Report[]; feedback: Feedback[] };
type Feedback = { id: string; publicId: string; message: string; createdAt: string; status: "NEW" | "REVIEWED" };

function money(cents: number | null) {
  return cents == null ? "—" : `A$${(cents / 100).toFixed(2)}`;
}

function duration(seconds: number) {
  const minutes = Math.floor(seconds / 60).toString().padStart(2, "0");
  const remainder = (seconds % 60).toString().padStart(2, "0");
  return `${minutes}:${remainder}`;
}

function date(value: string | null) {
  return value ? new Date(value).toLocaleString() : "—";
}

export default function AdminDashboardClient() {
  // Keep the login form available even when the API is temporarily offline.
  // The API is required to authenticate, but it should not block the page shell.
  const [authenticated, setAuthenticated] = useState(false);
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await corridorApi<Dashboard>("/api/admin/dashboard");
      setDashboard(result);
      setAuthenticated(true);
      setError(null);
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 401) setAuthenticated(false);
      else setError("The admin dashboard is temporarily unavailable.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (authenticated !== true) return;
    const timer = window.setInterval(() => void load(), 5000);
    return () => window.clearInterval(timer);
  }, [authenticated, load]);

  async function login() {
    setBusy(true);
    setError(null);
    try {
      await corridorApi("/api/admin/login", { method: "POST", body: JSON.stringify({ username, password }) });
      setPassword("");
      await load();
    } catch (reason) {
      setError(reason instanceof ApiError && reason.status === 401 ? "The admin password is not correct." : "Admin login is temporarily unavailable.");
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await corridorApi("/api/admin/logout", { method: "POST" }).catch(() => undefined);
    setDashboard(null);
    setAuthenticated(false);
  }

  if (authenticated === false) {
    return <CorridorShell><p className="text-sm font-medium uppercase tracking-[0.18em] text-blue-700">Admin login</p><h1 className="mt-3 text-3xl font-semibold tracking-tight">Administrator access</h1><p className="mt-3 text-sm leading-6 text-slate-600">This dashboard is restricted to CORRIDOR administration.</p><form className="mt-8 space-y-4" onSubmit={(event) => { event.preventDefault(); void login(); }}><label className="block text-sm font-medium text-slate-700" htmlFor="admin-username">Username<input id="admin-username" name="username" className="mt-2 h-14 w-full rounded-xl border border-slate-300 px-4" type="text" autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} /></label><label className="block text-sm font-medium text-slate-700" htmlFor="admin-password">Password<input id="admin-password" name="password" className="mt-2 h-14 w-full rounded-xl border border-slate-300 px-4" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label><button className="min-h-14 w-full rounded-xl bg-slate-950 px-5 font-semibold text-white disabled:opacity-50" disabled={busy || !username || !password}>{busy ? "Signing in…" : "ADMIN LOGIN"}</button></form>{error ? <p className="mt-5 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}</CorridorShell>;
  }

  if (!dashboard) return <CorridorShell><p className="text-sm text-slate-600">Loading admin dashboard…</p>{error ? <p className="mt-5 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}</CorridorShell>;
  const { summary } = dashboard;
  const feedback = dashboard.feedback;
  return <CorridorShell><div className="flex items-start justify-between gap-4"><div><p className="text-sm font-medium uppercase tracking-[0.18em] text-blue-700">Admin login</p><h1 className="mt-3 text-3xl font-semibold tracking-tight">Operations dashboard</h1></div><button className="text-sm text-slate-500 underline" onClick={() => void logout()}>Log out</button></div><div className="mt-7 grid grid-cols-2 gap-3"><div className="rounded-xl bg-slate-950 p-4 text-white"><p className="text-2xl font-semibold">{summary.activeNow}</p><p className="mt-1 text-xs text-slate-300">running trips</p></div><div className="rounded-xl bg-slate-100 p-4"><p className="text-2xl font-semibold">{summary.readyNow}</p><p className="mt-1 text-xs text-slate-500">ready trips</p></div><div className="rounded-xl bg-slate-100 p-4"><p className="text-2xl font-semibold">{summary.ridesToday}</p><p className="mt-1 text-xs text-slate-500">rides today</p></div><div className="rounded-xl bg-slate-100 p-4"><p className="text-2xl font-semibold">{money(summary.faresCalculatedTodayCents)}</p><p className="mt-1 text-xs text-slate-500">fares calculated</p></div></div><p className="mt-3 text-xs text-slate-500">Distance today: {(summary.distanceTodayMeters / 1000).toFixed(2)} km · Updates every five seconds.</p><section className="mt-8"><h2 className="text-lg font-semibold">Running trips</h2>{dashboard.activeRides.length === 0 ? <p className="mt-3 text-sm text-slate-500">No active trips.</p> : <div className="mt-3 space-y-3">{dashboard.activeRides.map((ride) => <ReportCard key={ride.publicId} ride={ride} active />)}</div>}</section><section className="mt-8"><h2 className="text-lg font-semibold">Recent reports</h2><div className="mt-3 space-y-3">{dashboard.reports.map((ride) => <ReportCard key={ride.publicId} ride={ride} />)}</div></section><section className="mt-8"><h2 className="text-lg font-semibold">Driver feedback</h2>{feedback.length === 0 ? <p className="mt-3 text-sm text-slate-500">No feedback messages.</p> : <div className="mt-3 space-y-3">{feedback.map((item) => <article className="rounded-2xl border border-amber-200 bg-amber-50 p-4" key={item.id}><div className="flex items-center justify-between gap-3"><span className="font-mono text-xs text-slate-500">{item.publicId}</span><span className="text-xs font-semibold uppercase text-amber-800">{item.status}</span></div><p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-slate-800">{item.message}</p><p className="mt-3 text-xs text-slate-500">{date(item.createdAt)}</p></article>)}</div>}</section></CorridorShell>;
}

function ReportCard({ ride, active = false }: { ride: Report; active?: boolean }) {
  return <article className={`rounded-2xl border p-4 ${active ? "border-emerald-200 bg-emerald-50" : "border-slate-200"}`}><div className="flex items-center justify-between gap-3"><span className="font-mono text-xs text-slate-500">{ride.publicId}</span><span className="text-xs font-semibold uppercase text-slate-600">{ride.status}</span></div><div className="mt-4 grid grid-cols-3 gap-2 text-center"><div><p className="font-semibold tabular-nums">{duration(ride.durationSeconds)}</p><p className="text-xs text-slate-500">time</p></div><div><p className="font-semibold tabular-nums">{(ride.distanceMeters / 1000).toFixed(2)}</p><p className="text-xs text-slate-500">km</p></div><div><p className="font-semibold tabular-nums">{money(ride.fareCents)}</p><p className="text-xs text-slate-500">fare</p></div></div><div className="mt-4 space-y-1 text-xs leading-5 text-slate-500"><p>Pairing: {ride.pairingStatus} · GPS points: {ride.pointCount}</p><p>Created: {date(ride.createdAt)}</p><p>Last activity: {date(ride.lastActivityAt)}</p>{ride.interruptionReason ? <p>Interruption: {ride.interruptionReason}</p> : null}</div></article>;
}
