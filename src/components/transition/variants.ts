// Pochi's page-change routines. Each destination gets its own move and tile pattern.

export type Variant = "run-left" | "run-right" | "drop-in" | "peek" | "snooze";

export const COVER_MS = 560; // tiles closing + Pochi entering
export const REVEAL_MS = 620; // tiles opening + Pochi leaving
export const MIN_HOLD_MS = 260; // let Pochi land even on instant navigations
export const HOLD_TIMEOUT_MS = 12_000;

const TILE_MS = 220;
const SPREAD_MS = COVER_MS - TILE_MS - 40;

export function labelFor(path: string): string {
  if (path === "/" || path.startsWith("/?")) return "Home";
  if (path.startsWith("/request-pay")) return "Request pay";
  if (path.startsWith("/groups")) return "Groups";
  if (path.startsWith("/post-pay")) return "Post pay";
  if (path.startsWith("/requests/")) return "Pay details";
  if (path.startsWith("/login")) return "See you soon";
  if (path.startsWith("/change-password")) return "New password";
  return "Loading";
}

/** Picks a routine from where you are and where you're headed. */
export function pickVariant(from: string, to: string): Variant {
  const toPath = to.split("?")[0] ?? to;
  if (from.startsWith("/login") || from.startsWith("/change-password")) return "drop-in";
  if (toPath === "/login") return "snooze";
  if (toPath.startsWith("/requests/")) return "peek";
  if (toPath === "/") return "run-right";
  return "run-left";
}

/** Delay (ms) for the tile at (x, y) in a cols×rows grid, by routine and phase. */
export function tileDelay(variant: Variant, phase: "cover" | "reveal", x: number, y: number, cols: number, rows: number): number {
  const nx = cols > 1 ? x / (cols - 1) : 0;
  const ny = rows > 1 ? y / (rows - 1) : 0;
  let t: number; // 0..1 ordering for the cover phase
  switch (variant) {
    case "run-left": // wave follows Pochi from the right edge
      t = (1 - nx) * 0.8 + ny * 0.2;
      break;
    case "run-right":
      t = nx * 0.8 + ny * 0.2;
      break;
    case "drop-in": {
      // Iris: edges close first, the center last (where Pochi lands).
      const dx = nx - 0.5;
      const dy = (ny - 0.5) * (rows / Math.max(cols, 1));
      t = 1 - Math.min(1, Math.hypot(dx, dy) / 0.72);
      break;
    }
    case "snooze": // blinds fall row by row, alternating columns lag a beat
      t = ny * 0.85 + (x % 2) * 0.15;
      break;
    case "peek": {
      // Checker dissolve with a deterministic shuffle.
      const h = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
      t = (h - Math.floor(h)) * 0.8 + ((x + y) % 2) * 0.2;
      break;
    }
  }
  // Reveal: run waves keep travelling the same way; iris opens from the center.
  const r = phase === "cover" ? t : variant === "drop-in" ? 1 - t : variant === "snooze" ? t : t;
  return Math.round(r * SPREAD_MS);
}

export const TILE_DURATION_MS = TILE_MS;
