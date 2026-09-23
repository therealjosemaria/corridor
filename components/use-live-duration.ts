"use client";

import { useEffect, useState } from "react";

/**
 * The server remains authoritative, but polling should not make a meter appear
 * to skip seconds between otherwise healthy responses.
 */
export function useLiveDuration(startedAt: string | null, serverDurationSeconds: number, active: boolean) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setNow(Date.now());
    if (!active || !startedAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active, startedAt]);

  if (!active || !startedAt) return serverDurationSeconds;
  const localDuration = Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000));
  return Math.max(serverDurationSeconds, localDuration);
}
