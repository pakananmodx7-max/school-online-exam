"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorText } from "@/lib/client/api";

export type ReportLoadError = { text: string; notFound: boolean };

/** Loads one GET endpoint; keeps the last data on a failed refresh. */
export function useReport<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ReportLoadError | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    setRefreshing(true);
    const r = await api<T>(path);
    if (mine !== seq.current) return;
    setRefreshing(false);
    if (r.ok) {
      setData(r.data);
      setError(null);
    } else {
      setError({ text: errorText(r.error), notFound: r.error.code === "NOT_FOUND" || r.error.code === "FORBIDDEN" });
    }
  }, [path]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch on mount
    void load();
  }, [load]);

  return { data, error, refreshing, reload: load };
}
