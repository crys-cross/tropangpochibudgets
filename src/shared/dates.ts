// Date helpers that never shift a calendar date through the browser's timezone.

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a real calendar date in YYYY-MM-DD form (handles leap days). */
export function isCalendarDate(value: string): boolean {
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1900 || y > 9999 || mo < 1 || mo > 12 || d < 1) return false;
  const dim = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return d <= dim;
}

/** "Nov 15, 2026" from "2026-11-15", formatted from its components (UTC used only as a
 *  neutral carrier, so the day never moves). */
export function formatCalendarDate(value: string, opts: Intl.DateTimeFormatOptions = {}): string {
  const m = DATE_RE.exec(value);
  if (!m) return value;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
  return new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC", ...opts }).format(d);
}

/** Event timestamps (absolute instants) shown in the application timezone. */
export function formatInstant(iso: string, timezone: string): string {
  return new Intl.DateTimeFormat("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
  }).format(new Date(iso));
}

/** Whole days between two calendar dates (b - a). */
export function daysBetween(a: string, b: string): number {
  const pa = DATE_RE.exec(a);
  const pb = DATE_RE.exec(b);
  if (!pa || !pb) return 0;
  const ua = Date.UTC(Number(pa[1]), Number(pa[2]) - 1, Number(pa[3]));
  const ub = Date.UTC(Number(pb[1]), Number(pb[2]) - 1, Number(pb[3]));
  return Math.round((ub - ua) / 86_400_000);
}

function zonedParts(instant: number, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(instant));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { y: get("year"), mo: get("month"), d: get("day"), h: get("hour"), mi: get("minute"), s: get("second") };
}

/** Offset (ms) of the timezone at an instant, derived from calendar arithmetic. */
function offsetAt(instant: number, timezone: string): number {
  const p = zonedParts(instant, timezone);
  return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.floor(instant / 1000) * 1000;
}

/**
 * Milliseconds until the next local midnight in `timezone`. Computes the next calendar day
 * and resolves its 00:00 instant with the zone's offset at that moment, so DST days that are
 * 23 or 25 hours long are handled (never "now + 24h").
 */
export function msUntilNextMidnight(timezone: string, now = Date.now()): number {
  const p = zonedParts(now, timezone);
  const next = new Date(Date.UTC(p.y, p.mo - 1, p.d + 1));
  const localMidnightAsUtc = Date.UTC(next.getUTCFullYear(), next.getUTCMonth(), next.getUTCDate());
  let guess = localMidnightAsUtc - offsetAt(localMidnightAsUtc, timezone);
  guess = localMidnightAsUtc - offsetAt(guess, timezone);
  return Math.max(1_000, guess - now);
}
