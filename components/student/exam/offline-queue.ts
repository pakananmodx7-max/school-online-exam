import type { ViolationType } from "@/lib/exams/types";

/** Answers not yet confirmed by the server, mirrored to localStorage so a refresh cannot lose them. */
export type PendingAnswer = { item_id: string; option_id: string | null; text: string | null; seq: number };
/** A security event not yet answered by the server. The same id is resent until it is. */
export type QueuedEvent = { client_event_id: string; type: ViolationType };

function read<T>(storage: "local" | "session", key: string, fallback: T): T {
  try {
    const raw = (storage === "local" ? window.localStorage : window.sessionStorage).getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(storage: "local" | "session", key: string, value: unknown | null) {
  try {
    const s = storage === "local" ? window.localStorage : window.sessionStorage;
    if (value === null) s.removeItem(key);
    else s.setItem(key, JSON.stringify(value));
  } catch {
    // Storage may be full or blocked; the in-memory queue still works.
  }
}

export const loadPending = (attemptId: string) => {
  const list = read<PendingAnswer[]>("local", `exam-pending:${attemptId}`, []);
  return Array.isArray(list) ? list.filter((p) => p && typeof p.item_id === "string" && typeof p.seq === "number") : [];
};
export const savePending = (attemptId: string, list: PendingAnswer[]) =>
  write("local", `exam-pending:${attemptId}`, list.length ? list : null);

export const loadEvents = (attemptId: string) => {
  const list = read<QueuedEvent[]>("local", `exam-events:${attemptId}`, []);
  return Array.isArray(list) ? list.filter((e) => e && typeof e.client_event_id === "string") : [];
};
export const saveEvents = (attemptId: string, list: QueuedEvent[]) =>
  write("local", `exam-events:${attemptId}`, list.length ? list : null);

export const loadFlags = (attemptId: string) => {
  const list = read<string[]>("session", `exam-flags:${attemptId}`, []);
  return Array.isArray(list) ? list : [];
};
export const saveFlags = (attemptId: string, ids: string[]) => write("session", `exam-flags:${attemptId}`, ids.length ? ids : null);

export function storageWorks(): boolean {
  try {
    const key = "exam-storage-test";
    window.localStorage.setItem(key, "1");
    window.localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
