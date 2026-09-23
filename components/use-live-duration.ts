"use client";

import { useEffect, useState } from "react";

/**
 * The server remains authoritative, but polling should not make a meter appear
 * to skip seconds between otherwise healthy responses.
 */
export function useLiveDuration(startedAt: string | null, serverDurationSeconds: number, ticking: boolean) {
  const [displayDuration, setDisplayDuration] = useState(serverDurationSeconds);

  useEffect(() => {
    const updateFromServer = () => setDisplayDuration((current) => Math.max(current, serverDurationSeconds));
    updateFromServer();
    if (!ticking || !startedAt) return;

    const tick = () => {
      const localDuration = Math.max(0, Math.floor((Date.now() - new Date(startedAt).getTime()) / 1000));
      setDisplayDuration((current) => Math.max(current, serverDurationSeconds, localDuration));
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [serverDurationSeconds, startedAt, ticking]);

  return displayDuration;
}
