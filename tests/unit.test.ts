import { describe, expect, it } from "vitest";
import { formatMoney, MAX_AMOUNT_MINOR, minorToDecimal, parseDecimalToMinor, parseMinorString } from "@/shared/money";
import { checkCustomSplit, evenSplit } from "@/shared/split";
import { daysBetween, formatCalendarDate, isCalendarDate, msUntilNextMidnight } from "@/shared/dates";
import { COVER_MS, TILE_DURATION_MS, labelFor, pickVariant, tileDelay } from "@/components/transition/variants";
import { batchFingerprint, deriveItemKey } from "@/server/batch-keys";
import { recordBatchSchema } from "@/server/validation";
import { passwordProblem } from "@/server/auth/password";

describe("password policy", () => {
  it("accepts 8–256 Unicode code points for user-chosen passwords", () => {
    expect(passwordProblem("🔑".repeat(7), "user")).toContain("at least 8");
    for (const length of [8, 15, 256]) {
      expect(passwordProblem("🔑".repeat(length), "user")).toBeNull();
    }
    expect(passwordProblem("a".repeat(257), "user")).toContain("at most 256");
  });

  it("keeps the 15-character default for provisioning and admin resets", () => {
    expect(passwordProblem("a".repeat(14))).toContain("at least 15");
    expect(passwordProblem("a".repeat(15))).toBeNull();
  });
});

describe("money parsing", () => {
  it("parses human decimals exactly", () => {
    expect(parseDecimalToMinor("1,250.50", 2)).toEqual({ ok: true, minor: 125050n });
    expect(parseDecimalToMinor("100", 2)).toEqual({ ok: true, minor: 10000n });
    expect(parseDecimalToMinor(".5", 2)).toEqual({ ok: true, minor: 50n });
    expect(parseDecimalToMinor(" 33.3 ", 2)).toEqual({ ok: true, minor: 3330n });
  });

  it("rejects excess precision instead of rounding", () => {
    expect(parseDecimalToMinor("1.234", 2).ok).toBe(false);
    expect(parseDecimalToMinor("0.001", 2).ok).toBe(false);
  });

  it("rejects zero, negatives, junk, bad grouping, and out-of-range", () => {
    for (const bad of ["", "0", "0.00", "-5", "abc", "1,23", "1.2.3", "1e3"]) {
      expect(parseDecimalToMinor(bad, 2).ok, bad).toBe(false);
    }
    expect(parseDecimalToMinor("100000000.01", 2).ok).toBe(false);
    expect(parseDecimalToMinor("100000000.00", 2)).toEqual({ ok: true, minor: MAX_AMOUNT_MINOR });
  });

  it("validates API minor-unit strings strictly", () => {
    expect(parseMinorString("2500")).toBe(2500n);
    for (const bad of ["0", "-1", "01", "1.5", "", 25, null, "99999999999999999999"]) {
      expect(parseMinorString(bad as unknown), String(bad)).toBeNull();
    }
  });

  it("formats exactly", () => {
    expect(formatMoney("123456789", "PHP", 2)).toBe("₱1,234,567.89");
    expect(formatMoney(5n, "PHP", 2)).toBe("₱0.05");
    expect(minorToDecimal("3334", 2)).toBe("33.34");
  });
});

describe("splits", () => {
  const ids = ["cccccccc-0000-4000-8000-000000000000", "aaaaaaaa-0000-4000-8000-000000000000", "bbbbbbbb-0000-4000-8000-000000000000"];

  it("PHP 100.00 three ways is 33.34 + 33.33 + 33.33 with the extra unit by UUID order", () => {
    const res = evenSplit(10000n, ids);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.allocations.map((a) => [a.userId[0], a.amountMinor])).toEqual([
      ["a", 3334n],
      ["b", 3333n],
      ["c", 3333n],
    ]);
    expect(res.extraUnitUserIds).toEqual([ids[1]]);
    expect(res.allocations.reduce((s, a) => s + a.amountMinor, 0n)).toBe(10000n);
  });

  it("is deterministic regardless of input order", () => {
    const a = evenSplit(10001n, ids);
    const b = evenSplit(10001n, [...ids].reverse());
    expect(a).toEqual(b);
  });

  it("rejects totals smaller than the participant count, empties, and duplicates", () => {
    expect(evenSplit(2n, ids).ok).toBe(false);
    expect(evenSplit(100n, []).ok).toBe(false);
    expect(evenSplit(100n, [ids[0]!, ids[0]!]).ok).toBe(false);
  });

  it("custom shares must be positive and sum exactly", () => {
    const mk = (amts: bigint[]) => amts.map((a, i) => ({ userId: ids[i]!, amountMinor: a }));
    expect(checkCustomSplit(100000n, mk([50000n, 30000n, 20000n])).ok).toBe(true);
    const under = checkCustomSplit(100000n, mk([50000n, 30000n, 19999n]));
    expect(under.ok).toBe(false);
    if (!under.ok) expect(under.differenceMinor).toBe(1n);
    const over = checkCustomSplit(100000n, mk([50000n, 30000n, 20001n]));
    if (!over.ok) expect(over.differenceMinor).toBe(-1n);
    expect(checkCustomSplit(100000n, mk([100000n, 0n])).ok).toBe(false);
  });
});

describe("calendar dates", () => {
  it("accepts real dates including leap days", () => {
    expect(isCalendarDate("2028-02-29")).toBe(true);
    expect(isCalendarDate("2026-02-29")).toBe(false);
    expect(isCalendarDate("2026-13-01")).toBe(false);
    expect(isCalendarDate("2026-11-31")).toBe(false);
    expect(isCalendarDate("2026-1-01")).toBe(false);
  });

  it("formats a due date without shifting the day in any browser timezone", () => {
    expect(formatCalendarDate("2026-11-15")).toBe("Nov 15, 2026");
    expect(formatCalendarDate("2026-01-01")).toBe("Jan 1, 2026");
  });

  it("counts days between calendar dates", () => {
    expect(daysBetween("2026-11-08", "2026-11-15")).toBe(7);
    expect(daysBetween("2026-11-08", "2026-11-03")).toBe(-5);
  });

  it("finds the next local midnight in Manila", () => {
    // 23:59:59 in Manila (UTC+8)
    expect(msUntilNextMidnight("Asia/Manila", Date.parse("2026-11-07T15:59:59Z"))).toBe(1000);
    expect(msUntilNextMidnight("Asia/Manila", Date.parse("2026-11-07T16:00:00Z"))).toBe(86_400_000);
  });

  it("handles 25-hour and 23-hour days around daylight-saving changes", () => {
    // New York leaves DST on 2026-11-01: that local day is 25 hours long.
    expect(msUntilNextMidnight("America/New_York", Date.parse("2026-11-01T04:00:00Z"))).toBe(25 * 3_600_000);
    // ...and enters DST on 2026-03-08: 23 hours long.
    expect(msUntilNextMidnight("America/New_York", Date.parse("2026-03-08T05:00:00Z"))).toBe(23 * 3_600_000);
  });
});

describe("page-change routines", () => {
  it("picks a routine for each kind of move", () => {
    expect(pickVariant("/login", "/")).toBe("drop-in");
    expect(pickVariant("/", "/login")).toBe("snooze");
    expect(pickVariant("/", "/request-pay")).toBe("run-left");
    expect(pickVariant("/post-pay", "/")).toBe("run-right");
    expect(pickVariant("/", "/requests/abc")).toBe("peek");
    expect(labelFor("/post-pay")).toBe("Post pay");
  });

  it("keeps every tile delay inside the cover window", () => {
    for (const v of ["run-left", "run-right", "drop-in", "peek", "snooze"] as const) {
      for (const phase of ["cover", "reveal"] as const) {
        for (let x = 0; x < 23; x++)
          for (let y = 0; y < 15; y++) {
            const d = tileDelay(v, phase, x, y, 23, 15);
            expect(d).toBeGreaterThanOrEqual(0);
            expect(d + TILE_DURATION_MS).toBeLessThanOrEqual(COVER_MS);
          }
      }
    }
  });
});

describe("payment batch keys", () => {
  const x = "aaaaaaaa-0000-4000-8000-000000000001";
  const y = "bbbbbbbb-0000-4000-8000-000000000002";
  const batchKey = "11111111-2222-4333-8444-555555555555";

  it("derives a deterministic, per-allocation UUID from the batch key", () => {
    const k = deriveItemKey(batchKey, x);
    expect(k).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(deriveItemKey(batchKey.toUpperCase(), x.toUpperCase())).toBe(k);
    expect(deriveItemKey(batchKey, y)).not.toBe(k);
    expect(deriveItemKey("99999999-2222-4333-8444-555555555555", x)).not.toBe(k);
  });

  it("fingerprints a batch independently of item order but not of amounts", () => {
    const a = [
      { allocationId: x, amountMinor: "100" },
      { allocationId: y, amountMinor: "200" },
    ];
    expect(batchFingerprint(a).equals(batchFingerprint([...a].reverse()))).toBe(true);
    expect(batchFingerprint(a).equals(batchFingerprint([a[0]!, { allocationId: y, amountMinor: "201" }]))).toBe(false);
  });

  it("validates batch payloads: 1–50 unique shares with positive amounts", () => {
    expect(recordBatchSchema.safeParse({ ownerId: y.toUpperCase(), items: [{ allocationId: x.toUpperCase(), amountMinor: "100", expectedRemainingMinor: "250" }] })).toMatchObject({
      success: true,
      data: { ownerId: y, items: [{ allocationId: x, amountMinor: "100", expectedRemainingMinor: "250" }] },
    });
    for (const bad of [
      { items: [] },
      { items: [{ allocationId: x, amountMinor: "0", expectedRemainingMinor: "1" }] },
      { items: [{ allocationId: "nope", amountMinor: "1", expectedRemainingMinor: "1" }] },
      { items: [{ allocationId: x, amountMinor: "1", expectedRemainingMinor: "9" }, { allocationId: x.toUpperCase(), amountMinor: "2", expectedRemainingMinor: "9" }] },
      { items: Array.from({ length: 51 }, (_, i) => ({ allocationId: `aaaaaaaa-0000-4000-8000-${String(i).padStart(12, "0")}`, amountMinor: "1", expectedRemainingMinor: "1" })) },
      { items: [{ allocationId: x, amountMinor: "1" }] }, // the reviewed balance is required
      { ownerId: undefined, items: [{ allocationId: x, amountMinor: "1", expectedRemainingMinor: "1" }] },
    ]) {
      expect(recordBatchSchema.safeParse({ ownerId: y, ...bad }).success).toBe(false);
    }
  });
});
