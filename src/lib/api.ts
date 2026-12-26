"use client";

import type { ApiErrorBody } from "@/shared/dto";

export type ApiFailure = { ok: false; status: number; code: string; message: string; fields?: Record<string, string> };
export type ApiResult<T> = { ok: true; status: number; data: T } | ApiFailure;

function readCookie(name: string): string | null {
  for (const part of document.cookie.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

/** Session-bound CSRF token (production uses the __Host- prefixed cookie). */
export const csrfToken = () => readCookie("__Host-csrf") ?? readCookie("pochi_csrf");

export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}

type Options = {
  method?: "GET" | "POST" | "PATCH";
  body?: unknown;
  idempotencyKey?: string;
  csrf?: string | null;
  signal?: AbortSignal;
};

export async function api<T>(path: string, opts: Options = {}): Promise<ApiResult<T>> {
  const method = opts.method ?? "GET";
  const headers: Record<string, string> = { Accept: "application/json" };
  if (method !== "GET") {
    headers["Content-Type"] = "application/json";
    const token = opts.csrf === undefined ? csrfToken() : opts.csrf;
    if (token) headers["X-CSRF-Token"] = token;
  }
  if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;

  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      credentials: "same-origin",
      cache: "no-store",
      signal: opts.signal,
    });
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    return {
      ok: false,
      status: 0,
      code: "NETWORK",
      message: "Couldn't reach the server. Your entries are kept — check your connection and try again.",
    };
  }

  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    /* non-JSON */
  }
  if (res.ok) return { ok: true, status: res.status, data: payload as T };
  const e = (payload as ApiErrorBody | null)?.error;
  return {
    ok: false,
    status: res.status,
    code: e?.code ?? "HTTP_" + res.status,
    message: e?.message ?? "The server could not complete that. Try again.",
    fields: e?.fields,
  };
}
