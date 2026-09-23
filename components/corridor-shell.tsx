import type { ReactNode } from "react";
import Link from "next/link";

export default function CorridorShell({ children, showBackToHome = false }: { children: ReactNode; showBackToHome?: boolean }) {
  return (
    <main className="min-h-screen bg-slate-50 text-slate-950">
      <div className="mx-auto min-h-screen w-full max-w-md bg-white px-5 py-6 shadow-sm sm:px-7">
        <div className="mb-8 border-b border-slate-100 pb-5">
          <span className="text-xl font-semibold tracking-[0.2em] text-slate-900">CORRIDOR</span>
        </div>
        {children}
        <div className="mt-10 flex flex-col items-center gap-3 border-t border-slate-100 pt-5 text-xs text-slate-500">
          {showBackToHome ? <Link className="text-sm font-medium underline underline-offset-4" href="/">Back to home</Link> : null}
          <a className="underline-offset-4 hover:underline" href="/history">Activity</a>
        </div>
      </div>
    </main>
  );
}
