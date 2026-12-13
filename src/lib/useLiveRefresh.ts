"use client";

import { useEffect, useRef } from "react";
import { msUntilNextMidnight } from "@/shared/dates";

/**
 * Keeps an open page current: refetch on window focus / tab visible, every `intervalMs`
 * while visible, and right after the next local midnight in the app timezone (when
 * Active requests may become Overdue). Timers are a convenience; the server recomputes
 * status on every read and mutation.
 */
export function useLiveRefresh(refresh: () => void, timezone: string, intervalMs = 60_000) {
  const fn = useRef(refresh);
  fn.current = refresh;

  useEffect(() => {
    let last = Date.now();
    const run = () => {
      last = Date.now();
      fn.current();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - last > 2_000) run();
    };
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") run();
    }, intervalMs);

    let midnight: number;
    const armMidnight = () => {
      midnight = window.setTimeout(() => {
        run();
        armMidnight();
      }, msUntilNextMidnight(timezone) + 1_500);
    };
    armMidnight();

    return () => {
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(interval);
      window.clearTimeout(midnight);
    };
  }, [timezone, intervalMs]);
}
