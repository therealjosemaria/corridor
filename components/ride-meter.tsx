type RideMeterProps = {
  publicId?: string;
  durationSeconds: number;
  distanceMeters: number;
  fareCents: number | null;
  minimumFareCents?: number;
  connectionHealthy?: boolean;
  completed?: boolean;
};

export default function RideMeter({ publicId, durationSeconds, distanceMeters, fareCents, minimumFareCents, connectionHealthy = true, completed = false }: RideMeterProps) {
  const live = !completed && connectionHealthy;
  const status = completed ? "Ride complete" : live ? "Ride in progress" : "Trying to reconnect";

  return (
    <section className={`rounded-2xl border p-5 ${completed ? "border-emerald-200 bg-white text-slate-950" : "border-slate-200 bg-slate-950 text-white"}`}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
        {!completed ? <span aria-hidden className={`h-2.5 w-2.5 rounded-full ${live ? "animate-pulse bg-emerald-400" : "bg-red-500"}`} /> : <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-emerald-600" />}
        <p className={`text-xs font-semibold uppercase tracking-[0.16em] ${completed ? "text-emerald-700" : live ? "text-emerald-300" : "text-red-300"}`}>{status}</p>
        </div>
        {publicId ? <p className={`font-mono text-[11px] ${completed ? "text-slate-500" : "text-slate-400"}`}>{publicId}</p> : null}
      </div>
      <div className="mt-5 grid grid-cols-3 gap-3 text-center">
        <Metric value={formatDuration(durationSeconds)} label="time" completed={completed} />
        <Metric value={(distanceMeters / 1000).toFixed(2)} label="km" completed={completed} />
        <Metric value={formatFare(fareCents)} label="fare" completed={completed} />
      </div>
      {minimumFareCents != null ? <p className={`mt-4 text-center text-xs ${completed ? "text-slate-500" : "text-slate-400"}`}>Minimum fare {formatFare(minimumFareCents)}</p> : null}
      {!completed && !connectionHealthy ? <p className="mt-5 text-center text-xs leading-5 text-red-200">Last known reading. It will update when Lime Wheels reconnects.</p> : null}
    </section>
  );
}

function Metric({ value, label, completed }: { value: string; label: string; completed: boolean }) {
  return <div><p className="text-2xl font-semibold tabular-nums">{value}</p><p className={`mt-1 text-xs ${completed ? "text-emerald-700" : "text-slate-400"}`}>{label}</p></div>;
}

function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60).toString().padStart(2, "0");
  const remainder = (seconds % 60).toString().padStart(2, "0");
  return `${minutes}:${remainder}`;
}

function formatFare(cents: number | null) {
  return cents == null ? "—" : `A$${(cents / 100).toFixed(2)}`;
}
