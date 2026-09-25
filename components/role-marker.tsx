type Role = "RIDER" | "DRIVER";

export default function RoleMarker({ role }: { role: Role }) {
  const label = role === "RIDER" ? "Rider" : "Driver";
  return <span className="inline-flex items-center gap-2 text-blue-700">
    <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-blue-50" aria-hidden="true">
      {role === "RIDER" ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5"><circle cx="12" cy="7" r="3.25" /><path d="M5.5 20c.55-3.7 3.1-5.75 6.5-5.75s5.95 2.05 6.5 5.75" strokeLinecap="round" /></svg> : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5"><path d="M5 14.5 6.6 8h10.8l1.6 6.5" strokeLinejoin="round" /><path d="M4.5 14.5h15v4.25a.75.75 0 0 1-.75.75h-1.5a.75.75 0 0 1-.75-.75V17H7.5v1.75a.75.75 0 0 1-.75.75h-1.5a.75.75 0 0 1-.75-.75V14.5Z" strokeLinejoin="round" /><circle cx="7.5" cy="14.5" r=".75" fill="currentColor" stroke="none" /><circle cx="16.5" cy="14.5" r=".75" fill="currentColor" stroke="none" /></svg>}
    </span>
    <span className="text-sm font-medium uppercase tracking-[0.18em]">{label}</span>
  </span>;
}
