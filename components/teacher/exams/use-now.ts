"use client";

import { useEffect, useState } from "react";

/** Current time in ms, refreshed every 30 s (0 until mounted). Keeps render pure. */
export function useNow(): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const first = setTimeout(() => setNow(Date.now()), 0);
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);
  return now;
}
