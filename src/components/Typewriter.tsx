"use client";

import { useEffect, useState } from "react";
import { isReducedMotion } from "@/lib/motion";

/** RPG dialog text that types itself out once. Screen readers get the full text at once. */
export function Typewriter({ text, cps = 48, className }: { text: string; cps?: number; className?: string }) {
  const [shown, setShown] = useState(text.length);
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (isReducedMotion()) return;
    setShown(0);
    setArmed(true);
    // Only type on first appearance; later text changes (live refresh) swap instantly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!armed) return;
    if (shown >= text.length) {
      setArmed(false);
      return;
    }
    const id = window.setTimeout(() => setShown((n) => Math.min(text.length, n + 2)), 2000 / cps);
    return () => window.clearTimeout(id);
  }, [armed, shown, text.length, cps]);

  const visible = armed ? text.slice(0, shown) : text;
  return (
    <span className={className}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {visible}
        {armed ? <span className="typewriter__ghost">{text.slice(shown)}</span> : null}
      </span>
    </span>
  );
}
