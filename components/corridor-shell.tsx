import type { ReactNode } from "react";
import Link from "next/link";
import GlobalNavigation from "@/components/global-navigation";
import SiteFooter from "@/components/site-footer";

export default function CorridorShell({ children }: { children: ReactNode }) {
  return (
    <main className="min-h-screen bg-slate-50 text-slate-950">
      <div className="mx-auto flex min-h-screen w-full max-w-md flex-col bg-white px-5 py-6 shadow-sm sm:px-7 lg:max-w-5xl lg:px-10 lg:py-8">
        <div className="relative z-[1002] mb-8 border-b border-slate-100 pb-5">
          <div className="flex items-center justify-between gap-4">
            <Link className="relative z-50 flex items-center gap-2 text-xl font-semibold tracking-[0.2em] text-slate-900" href="/">
              <span>Lime Wheels</span>
              <span className="text-base tracking-normal" aria-hidden="true">🍋‍🟩🛞</span>
            </Link>
            <GlobalNavigation />
          </div>
        </div>
        <div className="mx-auto w-full flex-1 lg:max-w-2xl">
          {children}
        </div>
        <SiteFooter />
      </div>
    </main>
  );
}
