import "server-only";
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { ZodError } from "zod";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields?: Record<string, string>,
    public headers?: Record<string, string>,
  ) {
    super(message);
  }
}

const NO_STORE = { "Cache-Control": "private, no-store" };

export function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return NextResponse.json(data, { status, headers: { ...NO_STORE, ...headers } });
}

export function errorJson(err: ApiError) {
  return json(
    { error: { code: err.code, message: err.message, ...(err.fields ? { fields: err.fields } : {}) } },
    err.status,
    err.headers,
  );
}

function fromZod(err: ZodError): ApiError {
  const fields: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = issue.path.join(".") || "_";
    if (!fields[key]) fields[key] = issue.message;
  }
  return new ApiError(422, "VALIDATION_FAILED", "Some fields need attention.", fields);
}

type Handler<C> = (req: Request, ctx: C) => Promise<Response>;

/** Wraps a route handler with the consistent error envelope. Unknown errors are logged with a
 *  correlation ID and never expose internals. */
export function route<C>(fn: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    try {
      return await fn(req, ctx);
    } catch (err) {
      if (err instanceof ApiError) return errorJson(err);
      if (err instanceof ZodError) return errorJson(fromZod(err));
      const correlationId = randomUUID();
      console.error(`[${correlationId}] ${req.method} ${new URL(req.url).pathname} failed:`, err);
      return errorJson(new ApiError(500, "INTERNAL", `Something went wrong on the server. Reference ${correlationId}.`));
    }
  };
}

const MAX_BODY_BYTES = 32 * 1024;

/** Reads a bounded JSON body. */
export async function readJson(req: Request): Promise<unknown> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) throw new ApiError(413, "BODY_TOO_LARGE", "The request body is too large.");
  const text = await req.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) throw new ApiError(413, "BODY_TOO_LARGE", "The request body is too large.");
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, "MALFORMED_JSON", "The request body is not valid JSON.");
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);

export function requireIdempotencyKey(req: Request): string {
  const key = req.headers.get("idempotency-key");
  if (!isUuid(key)) {
    throw new ApiError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a new UUID in the Idempotency-Key header for each intended submission.");
  }
  return key.toLowerCase();
}

/** The `group` query parameter. Lists and new requests never guess which group is meant. */
export function requireGroupParam(url: URL): string {
  return requireUuidParam(url.searchParams.get("group") ?? "", "group");
}

export function requireUuidParam(value: string, what: string): string {
  if (!isUuid(value)) throw new ApiError(404, "NOT_FOUND", `That ${what} does not exist.`);
  return value.toLowerCase();
}
