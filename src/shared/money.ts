// Exact money helpers shared by the browser and the server.
// Amounts are integer minor units (centavos for PHP) carried as bigint or decimal strings.

/** Documented business maximum for any single amount or total: 100,000,000.00 major units
 *  at exponent 2. Far below PostgreSQL BIGINT limits, so sums can never overflow. */
export const MAX_AMOUNT_MINOR = 10_000_000_000n;

export type ParseResult = { ok: true; minor: bigint } | { ok: false; error: string };

/** Parses human decimal input ("1,250.50") without floating point. Excess precision is
 *  rejected, never rounded. */
export function parseDecimalToMinor(input: string, exponent: number): ParseResult {
  const raw = input.trim().replace(/\s+/g, "");
  if (raw === "") return { ok: false, error: "Enter an amount." };
  if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d*)?$|^\.\d+$/.test(raw)) {
    return { ok: false, error: "Use numbers only, like 1250.50." };
  }
  const cleaned = raw.replace(/,/g, "");
  const [whole = "", frac = ""] = cleaned.split(".");
  if (frac.length > exponent) {
    return {
      ok: false,
      error: exponent === 0 ? "This currency has no decimal places." : `Use at most ${exponent} decimal places.`,
    };
  }
  const minor = BigInt(whole || "0") * 10n ** BigInt(exponent) + BigInt((frac || "").padEnd(exponent, "0") || "0");
  if (minor <= 0n) return { ok: false, error: "Enter an amount greater than zero." };
  if (minor > MAX_AMOUNT_MINOR) return { ok: false, error: "That amount is above the app limit." };
  return { ok: true, minor };
}

/** Strict validator for API payloads: a positive base-10 integer string. */
export function parseMinorString(value: unknown): bigint | null {
  if (typeof value !== "string" || !/^[1-9]\d{0,18}$/.test(value)) return null;
  const n = BigInt(value);
  return n > 0n && n <= MAX_AMOUNT_MINOR ? n : null;
}

export function minorToDecimal(minor: bigint | string, exponent: number): string {
  const n = typeof minor === "bigint" ? minor : BigInt(minor);
  const neg = n < 0n;
  const abs = neg ? -n : n;
  const base = 10n ** BigInt(exponent);
  const whole = (abs / base).toString();
  const frac = exponent > 0 ? "." + (abs % base).toString().padStart(exponent, "0") : "";
  return (neg ? "-" : "") + whole + frac;
}

const symbolCache = new Map<string, string>();
function currencySymbol(currency: string): string {
  let s = symbolCache.get(currency);
  if (!s) {
    const parts = new Intl.NumberFormat("en-PH", { style: "currency", currency }).formatToParts(0);
    s = parts.find((p) => p.type === "currency")?.value ?? currency + " ";
    symbolCache.set(currency, s);
  }
  return s;
}

/** "₱1,250.50" from minor units, exact for any size. */
export function formatMoney(minor: bigint | string, currency: string, exponent: number): string {
  const dec = minorToDecimal(minor, exponent);
  const neg = dec.startsWith("-");
  const [whole = "0", frac] = (neg ? dec.slice(1) : dec).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${neg ? "−" : ""}${currencySymbol(currency)}${grouped}${frac !== undefined ? "." + frac : ""}`;
}
