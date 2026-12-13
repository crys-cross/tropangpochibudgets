import "server-only";

export type AppConfig = {
  databaseUrl: string;
  appOrigin: string;
  timezone: string;
  currency: string;
  currencyExponent: number;
  trustProxy: boolean;
  isProduction: boolean;
};

let cached: AppConfig | undefined;

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable ${name}`);
  return value;
}

export function getConfig(): AppConfig {
  if (cached) return cached;

  const timezone = process.env.APP_TIMEZONE || "Asia/Manila";
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone });
  } catch {
    throw new Error(`APP_TIMEZONE "${timezone}" is not a valid IANA timezone`);
  }

  const currency = (process.env.APP_CURRENCY || "PHP").toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error(`APP_CURRENCY "${currency}" must be an ISO 4217 code`);
  const currencyExponent = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions()
    .maximumFractionDigits ?? 2;

  const appOrigin = new URL(required("APP_ORIGIN")).origin;

  cached = {
    databaseUrl: required("DATABASE_URL"),
    appOrigin,
    timezone,
    currency,
    currencyExponent,
    trustProxy: process.env.TRUST_PROXY === "true",
    isProduction: process.env.NODE_ENV === "production",
  };
  return cached;
}

/** Public, non-secret settings that the browser needs for formatting. */
export function publicSettings() {
  const c = getConfig();
  return { timezone: c.timezone, currency: c.currency, currencyExponent: c.currencyExponent };
}
