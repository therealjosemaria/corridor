import type { ReactNode } from "react";
import Link from "next/link";

export default function CorridorShell({ children }: { children: ReactNode }) {
  return (
    <main className="min-h-screen bg-slate-50 text-slate-950">
      <div className="mx-auto min-h-screen w-full max-w-md bg-white px-5 py-6 shadow-sm sm:px-7">
        <div className="mb-8 border-b border-slate-100 pb-5">
          <div className="flex items-center justify-between gap-4">
            <Link className="text-xl font-semibold tracking-[0.2em] text-slate-900" href="/">CORRIDOR</Link>
            <nav aria-label="Primary navigation" className="hidden items-center justify-end gap-1 sm:flex">
              <Link className="rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50" href="/">Home</Link>
              <Link className="rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50" href="/history">Activity</Link>
              <Link className="rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50" href="/help">How it works</Link>
              <Link className="rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50" href="/admin">Admin login</Link>
            </nav>
            <details className="relative sm:hidden">
              <summary aria-label="Open menu" className="flex h-11 w-11 cursor-pointer list-none flex-col items-center justify-center gap-1.5 rounded-lg border border-slate-200 text-slate-700">
                <span className="sr-only">Open menu</span>
                <span className="h-0.5 w-5 rounded-full bg-current" />
                <span className="h-0.5 w-5 rounded-full bg-current" />
                <span className="h-0.5 w-5 rounded-full bg-current" />
              </summary>
              <nav aria-label="Mobile navigation" className="absolute right-0 z-10 mt-2 w-56 rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
                <Link className="block rounded-lg px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50" href="/">Home</Link>
                <Link className="block rounded-lg px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50" href="/history">Activity</Link>
                <Link className="block rounded-lg px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50" href="/help">How it works</Link>
                <Link className="block rounded-lg px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50" href="/admin">Admin login</Link>
              </nav>
            </details>
          </div>
        </div>
        {children}
      </div>
    </main>
  );
}
