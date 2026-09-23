"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type WakeLockState = "IDLE" | "ACTIVE" | "PAUSED" | "UNAVAILABLE" | "BLOCKED";

type WakeLockSentinelLike = {
  release: () => Promise<void>;
  addEventListener: (type: "release", listener: () => void) => void;
};

type WakeLockNavigator = Navigator & {
  wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinelLike> };
};

/** Keeps a visible active-ride page awake when the browser and device allow it. */
export function useScreenWakeLock(enabled: boolean) {
  const sentinel = useRef<WakeLockSentinelLike | null>(null);
  const [state, setState] = useState<WakeLockState>("IDLE");

  const release = useCallback(async () => {
    const current = sentinel.current;
    sentinel.current = null;
    if (current) await current.release().catch(() => undefined);
  }, []);

  const request = useCallback(async () => {
    const wakeLock = (navigator as WakeLockNavigator).wakeLock;
    if (!wakeLock) {
      setState("UNAVAILABLE");
      return;
    }
    if (document.visibilityState !== "visible") {
      setState("PAUSED");
      return;
    }
    try {
      const next = await wakeLock.request("screen");
      sentinel.current = next;
      setState("ACTIVE");
      next.addEventListener("release", () => {
        if (sentinel.current === next) sentinel.current = null;
        setState(document.visibilityState === "visible" ? "BLOCKED" : "PAUSED");
      });
    } catch {
      setState("BLOCKED");
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      void release();
      setState("IDLE");
      return;
    }
    void request();
    return () => { void release(); };
  }, [enabled, release, request]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible" && enabled) void request();
      if (document.visibilityState !== "visible") setState("PAUSED");
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [enabled, request]);

  return { state };
}
