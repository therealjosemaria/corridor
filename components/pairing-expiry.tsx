"use client";

import { useEffect, useState } from "react";

function remainingSeconds(expiresAt: string) {
  return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 1000));
}

export default function PairingExpiry({ expiresAt }: { expiresAt: string | null }) {
  const [seconds, setSeconds] = useState(() => expiresAt ? remainingSeconds(expiresAt) : null);

  useEffect(() => {
    if (!expiresAt) {
      setSeconds(null);
      return;
    }
    const update = () => setSeconds(remainingSeconds(expiresAt));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [expiresAt]);

  if (seconds == null) return null;
  if (seconds === 0) return <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm leading-6 text-amber-900">This pairing code has expired. The rider can start again with a new QR.</p>;
  const minutes = Math.floor(seconds / 60).toString();
  const remainder = (seconds % 60).toString().padStart(2, "0");
  return <p className="mt-4 text-sm font-medium tabular-nums text-amber-900">Pairing code expires in {minutes}:{remainder}</p>;
}
