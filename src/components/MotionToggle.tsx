"use client";

import { useEffect, useState } from "react";
import { isReducedMotion, setMotionPref } from "@/lib/motion";
import { SparkleIcon } from "./icons";

/** Turns Pochi's animations on or off for this browser, overriding the system setting. */
export function MotionToggle({ className }: { className?: string }) {
  const [on, setOn] = useState<boolean | null>(null);

  useEffect(() => setOn(!isReducedMotion()), []);

  if (on === null) return null;
  return (
    <button
      type="button"
      className={["btn btn--paper btn--sm motion-toggle", className].filter(Boolean).join(" ")}
      aria-pressed={on}
      aria-label="Animations"
      title={on ? "Animations are on. Click to turn them off." : "Animations are off. Click to turn them on."}
      onClick={() => {
        setMotionPref(on ? "reduced" : "full");
        setOn(!on);
      }}
    >
      <span className="btn__face">
        <SparkleIcon size={14} className="motion-toggle__icon" />
        <span className="motion-toggle__text">Animations {on ? "on" : "off"}</span>
      </span>
    </button>
  );
}
