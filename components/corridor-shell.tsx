import type { ReactNode } from "react";
import Link from "next/link";

export default function CorridorShell({ children }: { children: ReactNode }) {
  return (
    <main className="min-h-screen bg-slate-50 text-slate-950">
      <div className="mx-auto min-h-screen w-full max-w-md bg-white px-5 py-6 shadow-sm sm:px-7">
        <div className="mb-8 border-b border-slate-100 pb-5">
          <span className="text-xl font-semibold tracking-[0.2em] text-slate-900">CORRIDOR</span>
          <nav aria-label="Primary navigation" className="mt-5 flex gap-2">
            <Link className="min-h-10 rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50" href="/">Home</Link>
            <Link className="min-h-10 rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50" href="/history">Activity</Link>
          </nav>
        </div>
        {children}
      </div>
    </main>
  );
}
