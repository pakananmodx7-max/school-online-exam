"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Server-authoritative countdown. Every server response calls `observe`, which
 * refreshes the offset between server and device clock and the deadline
 * (the deadline can move later when an admin adds time).
 */
export function useExamClock(onExtended: () => void) {
  const offsetRef = useRef(0);
  const deadlineRef = useRef<number | null>(null);
  const [offset, setOffset] = useState(0);
  const [deadline, setDeadline] = useState<number | null>(null);
  const [tick, setTick] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  const flags = useRef({ five: false, one: false });
  const onExtendedRef = useRef(onExtended);
  useEffect(() => {
    onExtendedRef.current = onExtended;
  });

  const observe = useCallback((s: { server_now: string; deadline_at: string }) => {
    const server = Date.parse(s.server_now);
    const next = Date.parse(s.deadline_at);
    if (Number.isNaN(server) || Number.isNaN(next)) return;
    offsetRef.current = server - Date.now();
    setOffset(offsetRef.current);
    const prev = deadlineRef.current;
    if (prev !== null && next > prev + 1000) {
      flags.current = { five: false, one: false };
      onExtendedRef.current();
    }
    if (prev !== next) {
      deadlineRef.current = next;
      setDeadline(next);
    }
    setTick(Date.now());
  }, []);

  useEffect(() => {
    if (deadline === null) return;
    const id = setInterval(() => {
      const now = Date.now();
      setTick(now);
      const left = deadline - (now + offsetRef.current);
      if (left <= 60_000 && left > 0 && !flags.current.one) {
        flags.current.one = true;
        flags.current.five = true;
        setAnnouncement("เหลือเวลา 1 นาที");
      } else if (left <= 300_000 && left > 60_000 && !flags.current.five) {
        flags.current.five = true;
        setAnnouncement("เหลือเวลา 5 นาที");
      }
    }, 250);
    return () => clearInterval(id);
  }, [deadline]);

  const remainingMs = deadline === null ? null : Math.max(0, deadline - (tick + offset));
  return { observe, remainingMs, announcement };
}

export function formatRemaining(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(h)}:${p(m)}:${p(s)}`;
}
