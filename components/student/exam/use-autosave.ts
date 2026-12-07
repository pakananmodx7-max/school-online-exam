"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/client/api";
import type { SavedAnswer, SyncResult } from "@/lib/exams/types";
import { loadPending, savePending, type PendingAnswer } from "./offline-queue";

export type SaveStatus = { kind: "saving" } | { kind: "saved"; at: string } | { kind: "offline" };

const HEARTBEAT_MS = 20_000;
const BACKOFF_MS = [2000, 5000, 10_000];

/**
 * Autosave and heartbeat in one loop: pending answers go out shortly after the
 * last change, and a sync is sent at least every 20 s even with nothing pending.
 * One request at a time; only what the server lists as accepted leaves the queue.
 */
export function useAutosave(opts: {
  attemptId: string | null;
  sessionId: string | null;
  active: boolean;
  onState: (s: SyncResult) => void;
}) {
  const [status, setStatus] = useState<SaveStatus>({ kind: "saving" });
  const [pendingCount, setPendingCount] = useState(0);
  const pending = useRef(new Map<string, PendingAnswer>());
  const inflight = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const failures = useRef(0);
  const seq = useRef(0);
  const alive = useRef(true);
  const sendRef = useRef<() => Promise<boolean>>(() => Promise.resolve(false));
  const live = useRef(opts);
  useEffect(() => {
    live.current = opts;
  });
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const persist = useCallback(() => {
    const id = live.current.attemptId;
    const list = [...pending.current.values()];
    if (id) savePending(id, list);
    setPendingCount(list.length);
  }, []);

  const schedule = useCallback((ms: number, run: () => void) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(run, ms);
  }, []);

  const send = useCallback((): Promise<boolean> => {
    if (inflight.current) return inflight.current;
    const { attemptId, sessionId, active } = live.current;
    if (!active || !attemptId) return Promise.resolve(false);
    const run = async (): Promise<boolean> => {
      const batch = [...pending.current.values()];
      if (batch.length) setStatus({ kind: "saving" });
      const r = await api<SyncResult>(`/api/student/attempts/${attemptId}/sync`, {
        body: {
          session_id: sessionId ?? crypto.randomUUID(),
          answers: batch.map((b) => ({ item_id: b.item_id, option_id: b.option_id, text: b.text, seq: b.seq })),
        },
      });
      inflight.current = null;
      if (!alive.current) return false;
      if (!r.ok) {
        const wait = BACKOFF_MS[Math.min(failures.current, BACKOFF_MS.length - 1)];
        failures.current += 1;
        setStatus({ kind: "offline" });
        schedule(wait, () => void sendRef.current());
        return false;
      }
      failures.current = 0;
      for (const a of r.data.accepted ?? []) {
        const p = pending.current.get(a.item_id);
        if (p && a.seq >= p.seq) pending.current.delete(a.item_id);
      }
      persist();
      setStatus(pending.current.size === 0 ? { kind: "saved", at: r.data.server_now } : { kind: "saving" });
      live.current.onState(r.data);
      if (alive.current) schedule(pending.current.size > 0 && r.data.ok ? 500 : HEARTBEAT_MS, () => void sendRef.current());
      return true;
    };
    inflight.current = run();
    return inflight.current;
  }, [persist, schedule]);

  useEffect(() => {
    sendRef.current = send;
  }, [send]);

  // Heartbeat loop while active; also resume the moment the network is back.
  const { active, attemptId } = opts;
  useEffect(() => {
    if (!active || !attemptId) return;
    schedule(pending.current.size > 0 ? 500 : 1000, () => void send());
    const onOnline = () => void send();
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("online", onOnline);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [active, attemptId, schedule, send]);

  // Warn before closing the page while anything is unsent.
  useEffect(() => {
    if (pendingCount === 0) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [pendingCount]);

  /** Load what the server has, replay what only this device has, and return the replayed items. */
  const seed = useCallback(
    (id: string, saved: SavedAnswer[]): PendingAnswer[] => {
      live.current = { ...live.current, attemptId: id };
      const serverSeq = new Map(saved.map((a) => [a.item_id, a.seq]));
      const stored = loadPending(id);
      let max = Date.now();
      for (const a of saved) max = Math.max(max, a.seq);
      const replay: PendingAnswer[] = [];
      for (const p of stored) {
        max = Math.max(max, p.seq);
        if (p.seq > (serverSeq.get(p.item_id) ?? -1)) {
          pending.current.set(p.item_id, p);
          replay.push(p);
        }
      }
      seq.current = Math.max(seq.current, max);
      persist();
      if (replay.length) {
        setStatus({ kind: "saving" });
        schedule(300, () => void send());
      }
      return replay;
    },
    [persist, schedule, send],
  );

  /** Record a changed answer. Essays are sent less often than choices. */
  const record = useCallback(
    (value: { item_id: string; option_id: string | null; text: string | null }, slow: boolean) => {
      seq.current = Math.max(seq.current + 1, Date.now());
      pending.current.set(value.item_id, { ...value, seq: seq.current });
      persist();
      setStatus({ kind: "saving" });
      if (failures.current === 0) schedule(slow ? 3000 : 1500, () => void send());
    },
    [persist, schedule, send],
  );

  /** Send everything now. True only when nothing is left unsent. */
  const flush = useCallback(async (): Promise<boolean> => {
    for (let i = 0; i < 3; i++) {
      if (inflight.current) await inflight.current;
      if (pending.current.size === 0) return true;
      const ok = await send();
      if (!ok) return false;
    }
    return pending.current.size === 0;
  }, [send]);

  /** Immediate sync, used after a timeout and while waiting for a teacher. */
  const syncNow = useCallback(() => send(), [send]);

  return { status, pendingCount, seed, record, flush, syncNow };
}
