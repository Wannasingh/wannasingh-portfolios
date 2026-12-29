// PF-15/PF-19: thin typed client for the Rust backend.
// The browser calls /api/v1 on the same origin; next.config.ts rewrites it to BACKEND_URL,
// so the HttpOnly session cookie travels without CORS. Nothing is kept in localStorage.

import type { ApiErrorBody } from "./types";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** True when the backend could not be reached at all (dev: not started yet). */
  get unreachable(): boolean {
    // A 503 *with* an API error body (e.g. "unavailable": uploads not configured) is an answer.
    return this.code === "unreachable";
  }
}

type Query = Record<string, string | number | undefined | null>;

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
  query?: Query;
  signal?: AbortSignal;
}

export const API_BASE = "/api/v1";

function buildUrl(path: string, query?: Query): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== "")
      params.set(key, String(value));
  }
  const qs = params.toString();
  return `${API_BASE}${path}${qs ? `?${qs}` : ""}`;
}

function isErrorBody(value: unknown): value is ApiErrorBody {
  if (typeof value !== "object" || value === null || !("error" in value))
    return false;
  const error = (value as { error: unknown }).error;
  return typeof error === "object" && error !== null && "message" in error;
}

export async function api<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const { method = "GET", body, query, signal } = options;
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;

  let response: Response;
  try {
    response = await fetch(buildUrl(path, query), {
      method,
      signal,
      credentials: "same-origin",
      headers:
        body === undefined || isForm
          ? undefined
          : { "Content-Type": "application/json" },
      body:
        body === undefined
          ? undefined
          : isForm
            ? (body as FormData)
            : JSON.stringify(body),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiError(
      0,
      "unreachable",
      "The server could not be reached. Please try again.",
    );
  }

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    if (isErrorBody(payload)) {
      const { code, message, fields } = payload.error;
      throw new ApiError(response.status, code, message, fields);
    }
    // The Rust API always answers with an ApiErrorBody. A bare 5xx comes from the Next.js proxy
    // when the backend is not listening, so report it as unreachable.
    if (response.status >= 500) {
      throw new ApiError(
        response.status,
        "unreachable",
        "The server could not be reached. Please try again.",
      );
    }
    throw new ApiError(
      response.status,
      "http_error",
      `Request failed (${response.status})`,
    );
  }
  return payload as T;
}

export function errorMessage(
  err: unknown,
  fallback = "Something went wrong",
): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return fallback;
}
