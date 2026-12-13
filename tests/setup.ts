import { existsSync } from "node:fs";
import path from "node:path";

const envFile = path.resolve(import.meta.dirname, "..", ".env.local");
if (existsSync(envFile)) process.loadEnvFile(envFile);

// Integration tests always run against the separate test database, never the app's.
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.APP_ORIGIN ??= "http://localhost:3000";
process.env.APP_TIMEZONE ??= "Asia/Manila";
process.env.APP_CURRENCY ??= "PHP";
