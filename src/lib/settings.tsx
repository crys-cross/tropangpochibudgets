"use client";

import { createContext, useCallback, useContext } from "react";
import { formatMoney } from "@/shared/money";
import type { MoneySettings } from "@/shared/dto";

const SettingsContext = createContext<MoneySettings>({ currency: "PHP", currencyExponent: 2, timezone: "Asia/Manila" });

export function SettingsProvider({ value, children }: { value: MoneySettings; children: React.ReactNode }) {
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export const useSettings = () => useContext(SettingsContext);

export function useMoney() {
  const s = useSettings();
  return useCallback((minor: string | bigint) => formatMoney(minor, s.currency, s.currencyExponent), [s.currency, s.currencyExponent]);
}

export function Money({ minor, className }: { minor: string | bigint; className?: string }) {
  const fmt = useMoney();
  return <span className={["num", className].filter(Boolean).join(" ")}>{fmt(minor)}</span>;
}
