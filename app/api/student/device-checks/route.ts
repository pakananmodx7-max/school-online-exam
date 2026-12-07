import type { NextRequest } from "next/server";
import { dbError, ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { parseUserAgent } from "@/lib/devices/user-agent";
import { deviceCheckSchema } from "@/lib/validation/grading-schemas";

/**
 * Stores the result of the readiness check the student's browser just ran.
 * Browser and operating system are named here from the request's User-Agent,
 * not taken from the page.
 */
export const POST = route(async (request: NextRequest) => {
  const { supabase } = await requireRole(["student"]);
  const body = await parseJson(request, deviceCheckSchema);
  const userAgent = request.headers.get("user-agent");
  const device = parseUserAgent(userAgent, { touchPoints: body.touch_points ?? 0 });
  const { data, error } = await supabase.rpc("record_device_check", {
    p_exam_id: body.exam_id ?? null,
    p_result: {
      ...device,
      user_agent: userAgent?.slice(0, 400) ?? null,
      screen: body.screen ?? null,
      fullscreen_ok: body.fullscreen_ok, visibility_ok: body.visibility_ok,
      storage_ok: body.storage_ok, connection_ok: body.connection_ok,
      latency_ms: body.latency_ms ?? null, clock_skew_seconds: body.clock_skew_seconds ?? null,
    },
  });
  if (error) throw dbError(error);
  return ok({ ...data, ...device }, 201);
});
