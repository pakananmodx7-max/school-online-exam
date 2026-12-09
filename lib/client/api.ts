import { REASONS_TH } from "@/lib/exams/labels";

export type ApiFailure = { code: string; message: string; details?: unknown };
export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiFailure };

/** Same-origin JSON call to /api/**. Never throws; network errors become a failure. */
export async function api<T>(
  path: string,
  init?: { method?: string; body?: unknown; form?: FormData; headers?: Record<string, string> },
): Promise<ApiResult<T>> {
  try {
    const response = await fetch(path, {
      method: init?.method ?? (init?.body !== undefined || init?.form ? "POST" : "GET"),
      headers: { ...(init?.body !== undefined ? { "Content-Type": "application/json" } : {}), ...init?.headers },
      body: init?.form ?? (init?.body !== undefined ? JSON.stringify(init.body) : undefined),
      credentials: "same-origin",
      cache: "no-store",
    });
    const json = await response.json().catch(() => null);
    if (response.ok && json && "data" in json) return { ok: true, data: json.data as T };
    return { ok: false, error: json?.error ?? { code: "INTERNAL", message: "Unexpected response" } };
  } catch {
    return { ok: false, error: { code: "NETWORK", message: "Network error" } };
  }
}

const MESSAGES_TH: Record<string, string> = {
  INVALID_CREDENTIALS: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง",
  RATE_LIMITED: "พยายามหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่",
  UNAUTHENTICATED: "กรุณาเข้าสู่ระบบใหม่",
  FORBIDDEN: "คุณไม่มีสิทธิ์ทำรายการนี้",
  PASSWORD_CHANGE_REQUIRED: "กรุณาเปลี่ยนรหัสผ่านชั่วคราวก่อน",
  NOT_FOUND: "ไม่พบข้อมูล",
  CONFLICT: "ข้อมูลซ้ำหรือถูกใช้งานอยู่",
  VALIDATION_ERROR: "ข้อมูลไม่ถูกต้อง",
  NETWORK: "เชื่อมต่อเครือข่ายไม่ได้ กรุณาลองใหม่",
  INTERNAL: "เกิดข้อผิดพลาด กรุณาลองใหม่",
};

/** The server's reason code for a validation or state error, if it sent one. */
export function errorReason(error: ApiFailure): string | null {
  const reason = (error.details as { reason?: unknown } | null | undefined)?.reason;
  return typeof reason === "string" ? reason : null;
}

export function errorText(error: ApiFailure): string {
  const reason = errorReason(error);
  if (reason && REASONS_TH[reason]) return REASONS_TH[reason];
  return MESSAGES_TH[error.code] ?? MESSAGES_TH.INTERNAL;
}

/**
 * Full page load, used after sign-in, sign-out and password change so that the
 * next render uses the new session cookie and no client-side cache.
 */
export function hardNavigate(path: string) {
  window.location.assign(path);
}
