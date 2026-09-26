"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const navigation = [
  { href: "/", label: "Home" },
  { href: "/help", label: "How it works" },
  { href: "/history", label: "Activity" },
  { href: "/admin", label: "Admin login" },
];

function isActivePath(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

export default function GlobalNavigation() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const originalOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  return (
    <>
      <nav aria-label="Primary navigation" className="hidden items-center justify-end gap-1 lg:flex">
        {navigation.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            aria-current={isActivePath(pathname, item.href) ? "page" : undefined}
            className={`rounded-full px-4 py-2.5 text-sm font-semibold transition ${isActivePath(pathname, item.href) ? "bg-slate-100 text-slate-950" : "text-slate-600 hover:bg-slate-50 hover:text-slate-950"}`}
          >
            {item.label}
          </Link>
        ))}
      </nav>

      <button
        type="button"
        className="relative z-[1001] inline-flex h-12 w-12 items-center justify-center rounded-full bg-slate-950 text-white shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-4 lg:hidden"
        aria-expanded={open}
        aria-controls="mobile-navigation"
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="sr-only">{open ? "Close menu" : "Open menu"}</span>
        <span className="flex w-5 flex-col gap-1.5" aria-hidden="true">
          <span className={`h-0.5 w-5 bg-current transition ${open ? "translate-y-2 rotate-45" : ""}`} />
          <span className={`h-0.5 w-5 bg-current transition ${open ? "opacity-0" : ""}`} />
          <span className={`h-0.5 w-5 bg-current transition ${open ? "-translate-y-2 -rotate-45" : ""}`} />
        </span>
      </button>

      <div className={`fixed inset-0 z-[1000] transition-opacity duration-300 lg:hidden ${open ? "pointer-events-auto bg-slate-950/20 opacity-100" : "pointer-events-none bg-transparent opacity-0"}`} aria-hidden={!open} onClick={() => setOpen(false)}>
        <div
          id="mobile-navigation"
          className={`absolute inset-y-0 right-0 w-full max-w-md bg-slate-50 px-5 pb-8 pt-28 shadow-[-22px_0_55px_rgba(15,23,42,0.16)] transition-transform duration-300 ease-out ${open ? "translate-x-0" : "translate-x-full"}`}
          onClick={(event) => event.stopPropagation()}
        >
          <nav className="flex flex-col gap-3" aria-label="Mobile navigation">
            {navigation.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                tabIndex={open ? undefined : -1}
                aria-current={isActivePath(pathname, item.href) ? "page" : undefined}
                className={`flex min-h-16 items-center rounded-2xl border px-5 py-4 text-xl font-semibold ${isActivePath(pathname, item.href) ? "border-slate-950 bg-slate-950 text-white" : "border-slate-200 bg-white text-slate-950"}`}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
      </div>
    </>
  );
}
