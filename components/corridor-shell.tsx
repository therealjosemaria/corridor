import type { ReactNode } from "react";

export default function CorridorShell({ children }: { children: ReactNode }) {
  return (
    <main className="min-h-screen bg-slate-50 text-slate-950">
      <div className="mx-auto min-h-screen w-full max-w-md bg-white px-5 py-6 shadow-sm sm:px-7">
        <div className="mb-8 flex items-center justify-between">
          <span className="text-xl font-semibold tracking-[0.2em] text-slate-900">CORRIDOR</span>
          <div className="flex items-center gap-4"><a className="text-sm text-slate-500 underline-offset-4 hover:underline" href="/help">Help</a><a className="text-sm text-slate-500 underline-offset-4 hover:underline" href="/admin">Admin login</a></div>
        </div>
        {children}
        <div className="mt-10 flex justify-center gap-5 border-t border-slate-100 pt-5 text-xs text-slate-500">
          <a className="underline-offset-4 hover:underline" href="/history">My rides</a>
        </div>
      </div>
    </main>
  );
}
