import { api } from "@/lib/client/api";
import type { DeviceCheckInput, DeviceCheckSaved, StudentExamList } from "@/lib/exams/types";
import { fullscreenSupported } from "@/components/student/exam/fullscreen";
import { storageWorks } from "@/components/student/exam/offline-queue";

export type CheckOutcome = {
  fullscreen_ok: boolean;
  visibility_ok: boolean;
  storage_ok: boolean;
  connection_ok: boolean;
  latency_ms: number | null;
  clock_skew_seconds: number | null;
  screen: string;
  touch_points: number;
  server_clock: string | null;
};

/** "fullscreen_ok" means the browser supports fullscreen; this never requests it. */
export async function runDeviceCheck(): Promise<CheckOutcome> {
  const wall0 = Date.now();
  const t0 = performance.now();
  const r = await api<StudentExamList>("/api/student/exams");
  const latency = Math.round(performance.now() - t0);
  const wall1 = Date.now();
  const connected = navigator.onLine && r.ok;
  return {
    fullscreen_ok: fullscreenSupported(),
    visibility_ok: typeof document.visibilityState === "string",
    storage_ok: storageWorks(),
    connection_ok: connected,
    latency_ms: r.ok ? latency : null,
    clock_skew_seconds: r.ok ? Math.round((Date.parse(r.data.server_now) - (wall0 + wall1) / 2) / 1000) : null,
    screen: `${window.screen.width}x${window.screen.height}`,
    touch_points: navigator.maxTouchPoints || 0,
    server_clock: r.ok ? r.data.server_now : null,
  };
}

export async function saveDeviceCheck(outcome: CheckOutcome, examId?: string | null): Promise<DeviceCheckSaved | null> {
  try {
    const body: DeviceCheckInput = {
      exam_id: examId ?? null,
      fullscreen_ok: outcome.fullscreen_ok,
      visibility_ok: outcome.visibility_ok,
      storage_ok: outcome.storage_ok,
      connection_ok: outcome.connection_ok,
      latency_ms: outcome.latency_ms,
      clock_skew_seconds: outcome.clock_skew_seconds,
      screen: /^\d{2,5}x\d{2,5}$/.test(outcome.screen) ? outcome.screen : null,
      touch_points: Math.min(100, Math.max(0, outcome.touch_points)),
    };
    const r = await api<DeviceCheckSaved>("/api/student/device-checks", { method: "POST", body });
    return r.ok ? r.data : null;
  } catch {
    return null;
  }
}
