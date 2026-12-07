import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError, type ZodType } from "zod";
import { ApiError } from "./errors";

const NO_STORE = { "Cache-Control": "no-store" };

export function ok<T>(data: T, status = 200) {
  return NextResponse.json({ data }, { status, headers: NO_STORE });
}

function fail(error: ApiError) {
  return NextResponse.json(
    { error: { code: error.code, message: error.message, details: error.details } },
    { status: error.status, headers: NO_STORE },
  );
}

/**
 * CSRF defence for cookie-authenticated writes: the request must come from a
 * page of this app. Browsers always send Origin on cross-site POSTs.
 */
function assertSameOrigin(request: NextRequest) {
  if (request.method === "GET" || request.method === "HEAD") return;
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  let originHost: string | null = null;
  try {
    originHost = origin ? new URL(origin).host : null;
  } catch {
    originHost = null;
  }
  if (!originHost || !host || originHost !== host) {
    throw new ApiError("BAD_ORIGIN", "Request origin is not allowed");
  }
}

/** Maps a PostgREST / Postgres error to an ApiError. Never leaks SQL text. */
export function dbError(error: { code?: string; message?: string }): ApiError {
  switch (error.code) {
    case "23505":
      return new ApiError("CONFLICT", "A record with the same key already exists");
    case "23503":
      return new ApiError("CONFLICT", "The record is referenced by other data");
    case "23514":
    case "22P02":
      return new ApiError("VALIDATION_ERROR", "The data violates a rule");
    case "22023":
      // Raised on purpose by our own functions; the message is a reason code.
      return new ApiError("VALIDATION_ERROR", "The data violates a rule", { reason: error.message });
    case "55000":
      return new ApiError("CONFLICT", "Not possible in the current state", { reason: error.message });
    case "42501":
      return new ApiError("FORBIDDEN", "Not allowed");
    case "P0002":
    case "PGRST116":
      return new ApiError("NOT_FOUND", "Not found");
    default:
      console.error("database error", error.code, error.message);
      return new ApiError("INTERNAL", "Unexpected error");
  }
}

type Handler<C> = (request: NextRequest, context: C) => Promise<Response>;

/** Wraps a Route Handler: origin check, uniform error envelope, no-store. */
export function route<C = unknown>(handler: Handler<C>): Handler<C> {
  return async (request, context) => {
    try {
      assertSameOrigin(request);
      return await handler(request, context);
    } catch (error) {
      if (error instanceof ApiError) return fail(error);
      if (error instanceof ZodError) {
        return fail(new ApiError("VALIDATION_ERROR", "Invalid input", error.issues));
      }
      console.error("unhandled api error", error);
      return fail(new ApiError("INTERNAL", "Unexpected error"));
    }
  };
}

export async function parseJson<T>(request: NextRequest, schema: ZodType<T>): Promise<T> {
  if (!(request.headers.get("content-type") || "").includes("application/json")) {
    throw new ApiError("VALIDATION_ERROR", "Content-Type must be application/json");
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new ApiError("VALIDATION_ERROR", "Body is not valid JSON");
  }
  return schema.parse(body);
}
