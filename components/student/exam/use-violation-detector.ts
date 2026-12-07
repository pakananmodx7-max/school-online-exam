"use client";

import { useCallback, useEffect, useRef } from "react";
import { api } from "@/lib/client/api";
import type { AttemptState, ViolationType } from "@/lib/exams/types";
import { fullscreenElement } from "./fullscreen";
import { loadEvents, saveEvents, type QueuedEvent } from "./offline-queue";

const RETRY_MS = 3000;

/**
 * Reports tab switches, window blur and fullscreen exit. The browser only
 * reports; the server decides. Each event keeps one id and is resent until the
 * server answers, so a dropped connection cannot hide it.
 */
export function useViolationDetector(opts: {
  attemptId: string | null;
  sessionId: string | null;
  /** Listening only while the exam is in progress. */
  active: boolean;
  requireFullscreen: boolean;
  /** Fired immediately, before the server answers, so the paper can be hidden at once. */
  onLocal: () => void;
  onState: (s: AttemptState) => void;
}) {
  const queue = useRef<QueuedEvent[]>([]);
  const draining = useRef(false);
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);
  const drainRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const live = useRef(opts);
  useEffect(() => {
    live.current = opts;
  });
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (retry.current) clearTimeout(retry.current);
    };
  }, []);

  const drain = useCallback(async () => {
    if (draining.current) return;
    draining.current = true;
    try {
      while (queue.current.length > 0 && alive.current) {
        const { attemptId, sessionId } = live.current;
        if (!attemptId) break;
        const ev = queue.current[0];
        const r = await api<AttemptState>(`/api/student/attempts/${attemptId}/violations`, {
          body: { session_id: sessionId ?? crypto.randomUUID(), type: ev.type, client_event_id: ev.client_event_id },
        });
        if (!alive.current) return;
        if (!r.ok && (r.error.code === "NETWORK" || r.error.code === "INTERNAL")) {
          if (retry.current) clearTimeout(retry.current);
          retry.current = setTimeout(() => void drainRef.current(), RETRY_MS);
          return;
        }
        // Answered (or refused for good): the event is done.
        queue.current = queue.current.filter((e) => e.client_event_id !== ev.client_event_id);
        saveEvents(attemptId, queue.current);
        if (r.ok) live.current.onState(r.data);
      }
    } finally {
      draining.current = false;
    }
  }, []);

  useEffect(() => {
    drainRef.current = drain;
  }, [drain]);

  const report = useCallback(
    (type: ViolationType) => {
      const { attemptId } = live.current;
      if (!attemptId) return;
      queue.current = [...queue.current, { client_event_id: crypto.randomUUID(), type }];
      saveEvents(attemptId, queue.current);
      live.current.onLocal();
      void drain();
    },
    [drain],
  );

  const { active, attemptId } = opts;

  // Events left over from a page that was refreshed or crashed.
  useEffect(() => {
    if (!attemptId) return;
    queue.current = loadEvents(attemptId);
    if (queue.current.length > 0) void drain();
  }, [attemptId, drain]);

  useEffect(() => {
    const onOnline = () => void drain();
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [drain]);

  useEffect(() => {
    if (!active) return;
    let fullscreenEntered = fullscreenElement() !== null;
    let blurTimer: ReturnType<typeof setTimeout> | null = null;

    const onVisibility = () => {
      if (document.visibilityState === "hidden") report("tab_hidden");
    };
    const onBlur = () => {
      if (blurTimer) clearTimeout(blurTimer);
      blurTimer = setTimeout(() => {
        blurTimer = null;
        if (!document.hasFocus() && document.visibilityState !== "hidden") report("window_blur");
      }, 800);
    };
    const onFocus = () => {
      if (blurTimer) clearTimeout(blurTimer);
      blurTimer = null;
    };
    const onFullscreen = () => {
      if (fullscreenElement()) {
        fullscreenEntered = true;
      } else if (fullscreenEntered) {
        fullscreenEntered = false;
        if (live.current.requireFullscreen) report("fullscreen_exit");
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    document.addEventListener("fullscreenchange", onFullscreen);
    document.addEventListener("webkitfullscreenchange", onFullscreen);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("fullscreenchange", onFullscreen);
      document.removeEventListener("webkitfullscreenchange", onFullscreen);
      if (blurTimer) clearTimeout(blurTimer);
    };
  }, [active, report]);

  const hasPending = useCallback(() => queue.current.length > 0 || draining.current, []);
  return { hasPending };
}
