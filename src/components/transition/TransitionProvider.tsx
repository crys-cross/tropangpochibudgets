"use client";

import { createContext, startTransition, useCallback, useContext, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { preload } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import {
  COVER_MS,
  HOLD_TIMEOUT_MS,
  MIN_HOLD_MS,
  REVEAL_MS,
  labelFor,
  pickVariant,
  tileDelay,
  type Variant,
} from "./variants";
import { CoinIcon, CoinEdgeIcon, SparkleIcon } from "../icons";
import { isReducedMotion } from "@/lib/motion";

type Phase = "idle" | "cover" | "hold" | "reveal";
type Mode = "full" | "reveal-only" | "fade";

type Scene = {
  id: number;
  phase: Phase;
  variant: Variant;
  mode: Mode;
  label: string;
  cols: number;
  rows: number;
  tile: number;
  vw: number;
};

type NavOptions = { variant?: Variant; label?: string; replace?: boolean };
type Ctx = { navigate: (href: string, opts?: NavOptions) => void; busy: boolean };

const TransitionContext = createContext<Ctx>({ navigate: () => {}, busy: false });
export const useTransitionNav = () => useContext(TransitionContext);

const MASCOT = "/pochi/pochi-mascot.webp";
const MASCOT_ASLEEP = "/pochi/pochi-mascot-blink.webp";

function grid(vw: number, vh: number) {
  const tile = vw < 600 ? 48 : 64;
  return { tile, cols: Math.ceil(vw / tile), rows: Math.ceil(vh / tile), vw };
}

const prefersReduced = isReducedMotion;

function focusPageHeading() {
  const h = document.querySelector<HTMLElement>("[data-page-heading]");
  h?.focus({ preventScroll: true });
}

export function TransitionProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [scene, setScene] = useState<Scene | null>(null);
  const phaseRef = useRef<Phase>("idle");
  const pending = useRef<{ from: string; pushedAt: number } | null>(null);
  const timers = useRef<number[]>([]);
  const lastPath = useRef(pathname);

  preload(MASCOT, { as: "image" });
  preload(MASCOT_ASLEEP, { as: "image" });

  const later = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  };
  const clearTimers = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };
  const setPhase = (phase: Phase) => {
    phaseRef.current = phase;
    setScene((s) => (s ? { ...s, phase } : s));
  };

  const finish = useCallback(() => {
    phaseRef.current = "idle";
    setScene(null);
    focusPageHeading();
  }, []);

  const reveal = useCallback(() => {
    setPhase("reveal");
    later(finish, (prefersReduced() ? 200 : REVEAL_MS) + 60);
  }, [finish]);

  const navigate = useCallback(
    (href: string, opts: NavOptions = {}) => {
      if (phaseRef.current !== "idle") return;
      const url = new URL(href, window.location.href);
      if (url.origin !== window.location.origin) {
        window.location.assign(href);
        return;
      }
      const go = () => startTransition(() => (opts.replace ? router.replace(href) : router.push(href)));
      if (url.pathname === window.location.pathname) {
        go();
        return;
      }
      const reduced = prefersReduced();
      const variant = opts.variant ?? pickVariant(window.location.pathname, url.pathname + url.search);
      clearTimers();
      phaseRef.current = "cover";
      pending.current = { from: window.location.pathname, pushedAt: 0 };
      setScene({
        id: Date.now(),
        phase: "cover",
        variant,
        mode: reduced ? "fade" : "full",
        label: opts.label ?? labelFor(url.pathname),
        ...grid(window.innerWidth, window.innerHeight),
      });
      later(
        () => {
          if (pending.current) pending.current.pushedAt = performance.now();
          setPhase("hold");
          go();
          later(() => {
            if (pending.current) {
              pending.current = null;
              reveal();
            }
          }, HOLD_TIMEOUT_MS);
        },
        reduced ? 160 : COVER_MS,
      );
    },
    [router, reveal],
  );

  // The new route has committed: open the curtain (or play a quick reveal for back/forward).
  useEffect(() => {
    const prev = lastPath.current;
    lastPath.current = pathname;
    if (prev === pathname) return;
    const p = pending.current;
    if (p) {
      pending.current = null;
      clearTimers();
      const elapsed = performance.now() - p.pushedAt;
      later(reveal, Math.max(0, MIN_HOLD_MS - elapsed));
    } else if (phaseRef.current === "idle") {
      const reduced = prefersReduced();
      phaseRef.current = "reveal";
      setScene({
        id: Date.now(),
        phase: "reveal",
        variant: "peek",
        mode: reduced ? "fade" : "reveal-only",
        label: labelFor(pathname),
        ...grid(window.innerWidth, window.innerHeight),
      });
      later(finish, (reduced ? 200 : REVEAL_MS) + 60);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  useEffect(() => () => clearTimers(), []);

  const ctx = useMemo(() => ({ navigate, busy: scene !== null }), [navigate, scene]);

  return (
    <TransitionContext.Provider value={ctx}>
      {children}
      {scene ? <Overlay scene={scene} /> : null}
    </TransitionContext.Provider>
  );
}

/* -------------------------------------------------------------------------- */

const COIN_STOPS = [0.84, 0.67, 0.33, 0.16];

function Overlay({ scene }: { scene: Scene }) {
  const { variant, cols, rows, tile, mode, phase, vw } = scene;

  const tiles = useMemo(() => {
    const out: { key: number; alt: number; din: number; dout: number }[] = [];
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++)
        out.push({
          key: y * cols + x,
          alt: (x + y) % 2,
          din: tileDelay(variant, "cover", x, y, cols, rows),
          dout: tileDelay(variant, "reveal", x, y, cols, rows),
        });
    return out;
  }, [variant, cols, rows]);

  // Coins Pochi collects on a run: two on the way in, two on the way out.
  const coins = useMemo(() => {
    if (variant !== "run-left" && variant !== "run-right") return [];
    const travel = vw / 2 + 160;
    return COIN_STOPS.map((f, i) => {
      const pos = variant === "run-left" ? f : 1 - f;
      const offset = Math.abs((pos - 0.5) * vw);
      const inbound = i < 2;
      const at = inbound ? ((travel - offset) / travel) * COVER_MS : (offset / travel) * REVEAL_MS;
      return { left: pos * 100, at: Math.round(at), inbound };
    });
  }, [variant, vw]);

  return (
    <div
      className={`tx tx--${variant} tx--${mode}`}
      data-phase={phase}
      aria-hidden="true"
      style={{ "--tile": `${tile}px`, "--cols": cols } as CSSProperties}
    >
      {mode === "fade" ? (
        <div className="tx__fade" />
      ) : (
        <div className="tx__tiles">
          {tiles.map((t) => (
            <i key={t.key} className="tx__tile" data-alt={t.alt} style={{ "--din": `${t.din}ms`, "--dout": `${t.dout}ms` } as CSSProperties} />
          ))}
        </div>
      )}

      {mode !== "fade" ? (
        <div className="tx__stage">
          {coins.map((c, i) => (
            <span
              key={i}
              className={`tx__pickup ${c.inbound ? "tx__pickup--in" : "tx__pickup--out"}`}
              style={{ left: `${c.left}%`, "--at": `${c.at}ms` } as CSSProperties}
            >
              <span className="tx__pickup-spin">
                <CoinIcon size={36} className="tx__pickup-face" />
                <CoinEdgeIcon size={36} className="tx__pickup-edge" />
              </span>
            </span>
          ))}

          <div className="tx__actor">
            <div className="tx__body">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                className="tx__pochi pochi-mascot"
                src={variant === "snooze" ? MASCOT_ASLEEP : MASCOT}
                width={256}
                height={256}
                alt=""
                draggable={false}
              />
            </div>
            <span className="tx__dust tx__dust--1" />
            <span className="tx__dust tx__dust--2" />
            <span className="tx__dust tx__dust--3" />
            <span className="tx__glint">
              <SparkleIcon size={28} />
            </span>
            <span className="tx__z tx__z--1">z</span>
            <span className="tx__z tx__z--2">z</span>
            <span className="tx__z tx__z--3">Z</span>
          </div>
          <p className="tx__label">{scene.label}</p>
        </div>
      ) : (
        <div className="tx__calm">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="pochi-mascot" src={MASCOT} width={256} height={256} alt="" draggable={false} />
          <p className="tx__label tx__label--plain">{scene.label}</p>
        </div>
      )}
    </div>
  );
}
