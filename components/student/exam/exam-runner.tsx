"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Spinner } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { api, errorText } from "@/lib/client/api";
import { REASONS_TH } from "@/lib/exams/labels";
import type { AttemptPaper, AttemptStart, AttemptState, PaperItem, SubmitResult, UnlockResult } from "@/lib/exams/types";
import { CancelledScreen } from "./cancelled-screen";
import { ExamTopBar } from "./exam-top-bar";
import { FinishedScreen } from "./finished-screen";
import { enterFullscreen, leaveFullscreen } from "./fullscreen";
import { LockScreen } from "./lock-screen";
import { loadFlags, saveFlags } from "./offline-queue";
import { QuestionNavigator } from "./question-navigator";
import { QuestionView, type AnswerValue } from "./question-view";
import { ReadinessCheck, type Readiness } from "./readiness-check";
import { SessionReplacedScreen } from "./session-replaced-screen";
import { SubmitDialog } from "./submit-dialog";
import { SuspendedScreen } from "./suspended-screen";
import { useAutosave } from "./use-autosave";
import { useExamClock } from "./use-exam-clock";
import { useViolationDetector } from "./use-violation-detector";

type Phase = "ready" | "entering" | "in_progress" | "locked" | "suspended" | "finished" | "cancelled" | "replaced";
type Source = "sync" | "violation" | "start" | "paper" | "unlock" | "submit";
type Paper = { exam: AttemptPaper["exam"]; items: PaperItem[] };

const TERMINAL: Phase[] = ["finished", "cancelled", "replaced"];

export function ExamRunner({ examId }: { examId: string }) {
  const toast = useToast();
  const [phase, setPhase] = useState<Phase>("ready");
  const phaseRef = useRef<Phase>("ready");
  const [startError, setStartError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [state, setState] = useState<AttemptState | null>(null);
  const [paper, setPaper] = useState<Paper | null>(null);
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>({});
  const [current, setCurrent] = useState(0);
  const [flags, setFlags] = useState<string[]>([]);
  const [sheet, setSheet] = useState(false);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [submitBusy, setSubmitBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [timedOut, setTimedOut] = useState(false);
  const [reinstated, setReinstated] = useState(false);

  const optimistic = useRef(false);
  const submittedByUser = useRef(false);
  const timeUpRef = useRef(false);
  const idempotencyKey = useRef<string | null>(null);
  const hasPendingEvents = useRef<() => boolean>(() => false);
  const paperRef = useRef<Paper | null>(null);

  const go = useCallback((p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
    if (p !== "in_progress") {
      setSubmitOpen(false);
      setSheet(false);
    }
  }, []);

  const clock = useExamClock(() => toast.success("ได้รับเวลาเพิ่ม"));
  const { observe, remainingMs, announcement } = clock;

  /** Every server answer ends up here: the UI only follows what the server says. */
  const applyState = useCallback(
    (s: AttemptState, source: Source) => {
      observe(s);
      setState(s);
      const now = phaseRef.current;
      if (TERMINAL.includes(now)) return;
      if (s.reason === "SESSION_REPLACED") {
        if (now === "suspended" && s.status === "in_progress") setReinstated(true);
        else go("replaced");
        return;
      }
      switch (s.status) {
        case "submitted":
          setTimedOut(source !== "start" && !submittedByUser.current && timeUpRef.current);
          void leaveFullscreen();
          go("finished");
          break;
        case "cancelled":
          void leaveFullscreen();
          go("cancelled");
          break;
        case "suspended":
          go("suspended");
          break;
        case "locked":
          go("locked");
          break;
        case "in_progress":
          if (now === "suspended") {
            setReinstated(true);
          } else if (now === "locked") {
            if (source === "sync" && optimistic.current && hasPendingEvents.current()) return;
            optimistic.current = false;
            if (paperRef.current) go("in_progress");
          }
          break;
      }
    },
    [observe, go],
  );

  const autosave = useAutosave({
    attemptId,
    sessionId,
    active: phase === "in_progress" || phase === "locked" || phase === "suspended",
    onState: (s) => applyState(s, "sync"),
  });
  const { flush, syncNow, seed, record } = autosave;

  const detector = useViolationDetector({
    attemptId,
    sessionId,
    active: phase === "in_progress",
    requireFullscreen: state?.require_fullscreen ?? true,
    onLocal: () => {
      if (phaseRef.current !== "in_progress") return;
      optimistic.current = true;
      go("locked");
    },
    onState: (s) => {
      optimistic.current = false;
      applyState(s, "violation");
    },
  });
  useEffect(() => {
    hasPendingEvents.current = detector.hasPending;
  });

  const loadPaper = useCallback(
    async (id: string, sid: string | null) => {
      setLoadError(null);
      if (!sid) {
        setLoadError("ไม่พบรหัสเข้าสอบ กรุณาโหลดหน้านี้ใหม่");
        go("entering");
        return;
      }
      const r = await api<AttemptPaper>(`/api/student/attempts/${id}`, { headers: { "x-exam-session": sid } });
      if (!r.ok) {
        setLoadError(errorText(r.error));
        go("entering");
        return;
      }
      const d = r.data;
      if (d.status !== "in_progress" || d.ok === false || !d.items) {
        applyState(d, "paper");
        return;
      }
      observe(d);
      setState(d);
      const saved = d.answers ?? [];
      const map: Record<string, AnswerValue> = {};
      for (const a of saved) map[a.item_id] = { option_id: a.option_id, text: a.text };
      for (const p of seed(id, saved)) map[p.item_id] = { option_id: p.option_id, text: p.text };
      const next = { exam: d.exam, items: d.items };
      paperRef.current = next;
      setPaper(next);
      setAnswers(map);
      setFlags(loadFlags(id).filter((f) => d.items?.some((i) => i.id === f)));
      setCurrent((c) => Math.min(c, Math.max(0, d.items!.length - 1)));
      optimistic.current = false;
      go("in_progress");
    },
    [applyState, observe, seed, go],
  );

  const begin = async (r: Readiness) => {
    setStarting(true);
    setStartError(null);
    // Fullscreen needs the click gesture, so it comes before any await on the network.
    const fullscreen = await enterFullscreen();
    const res = await api<AttemptStart>(`/api/student/exams/${examId}/attempt`, {
      body: {
        device: {
          fullscreen,
          visibility: r.visibility,
          storage: r.storage,
          user_agent: navigator.userAgent.slice(0, 300),
          screen: `${window.screen.width}x${window.screen.height}`,
        },
      },
    });
    if (!res.ok) {
      setStartError(errorText(res.error));
      setStarting(false);
      void leaveFullscreen();
      return;
    }
    const d = res.data;
    setAttemptId(d.attempt_id);
    setSessionId(d.session_id);
    observe(d);
    setState(d);
    setStarting(false);
    if (d.status === "in_progress" || d.status === "locked") {
      go("entering");
      await loadPaper(d.attempt_id, d.session_id);
    } else {
      applyState(d, "start");
    }
  };

  const unlock = async (code: string): Promise<string | null> => {
    if (!attemptId) return REASONS_TH.ATTEMPT_LOCKED;
    await enterFullscreen();
    const r = await api<UnlockResult>(`/api/student/attempts/${attemptId}/unlock`, {
      body: { session_id: sessionId ?? crypto.randomUUID(), code },
    });
    if (!r.ok) return errorText(r.error);
    const d = r.data;
    if (d.ok && d.status === "in_progress" && d.session_id) {
      setSessionId(d.session_id);
      await loadPaper(attemptId, d.session_id);
      return null;
    }
    if (d.reason === "UNLOCK_CODE_INVALID") {
      return `รหัสไม่ถูกต้องหรือหมดอายุ${typeof d.tries_left === "number" ? ` เหลือโอกาสอีก ${d.tries_left} ครั้ง` : ""}`;
    }
    if (d.reason === "ATTEMPT_NOT_LOCKED" && d.status === "in_progress" && hasPendingEvents.current()) {
      return "กำลังบันทึกเหตุการณ์ กรุณารอสักครู่แล้วลองใหม่";
    }
    if (d.status !== "locked") {
      applyState(d, "unlock");
      return null;
    }
    setState(d);
    return (d.reason && REASONS_TH[d.reason]) || "ปลดล็อกไม่สำเร็จ กรุณาลองใหม่";
  };

  const change = (item: PaperItem, v: AnswerValue, slow: boolean) => {
    setAnswers((a) => ({ ...a, [item.id]: v }));
    record({ item_id: item.id, option_id: v.option_id, text: v.text }, slow);
  };

  const toggleFlag = (id: string) => {
    if (!attemptId) return;
    const next = flags.includes(id) ? flags.filter((f) => f !== id) : [...flags, id];
    setFlags(next);
    saveFlags(attemptId, next);
  };

  const submit = async () => {
    if (!attemptId || !sessionId) return;
    setSubmitBusy(true);
    setSubmitError(null);
    const flushed = await flush();
    if (phaseRef.current !== "in_progress") {
      setSubmitBusy(false);
      return;
    }
    if (!flushed) {
      setSubmitBusy(false);
      setSubmitError("ยังส่งคำตอบไม่ได้ เพราะเชื่อมต่อระบบไม่ได้ คำตอบยังเก็บไว้ในเครื่อง กรุณาตรวจอินเทอร์เน็ตแล้วกดยืนยันอีกครั้ง");
      return;
    }
    idempotencyKey.current ??= crypto.randomUUID();
    const r = await api<SubmitResult>(`/api/student/attempts/${attemptId}/submit`, {
      body: { session_id: sessionId ?? crypto.randomUUID(), idempotency_key: idempotencyKey.current },
    });
    setSubmitBusy(false);
    if (!r.ok) {
      setSubmitError("ส่งข้อสอบไม่สำเร็จ กรุณากดยืนยันอีกครั้ง (ระบบจะไม่ส่งซ้ำ)");
      return;
    }
    submittedByUser.current = r.data.status === "submitted";
    applyState(r.data, "submit");
    if (r.data.status === "in_progress") setSubmitError("ส่งข้อสอบไม่สำเร็จ กรุณากดยืนยันอีกครั้ง");
  };

  // Time is up: stop input, send what is left, then ask the server until it closes the attempt.
  const timeUp = remainingMs === 0 && (phase === "in_progress" || phase === "locked");
  useEffect(() => {
    timeUpRef.current = timeUp;
    if (!timeUp) return;
    void flush().then(() => syncNow());
    const id = setInterval(() => void syncNow(), 3000);
    return () => clearInterval(id);
  }, [timeUp, flush, syncNow]);

  // ------------------------------------------------------------------ render
  let body: React.ReactNode;
  if (phase === "ready") {
    body = <ReadinessCheck examId={examId} starting={starting} error={startError} onBegin={(r) => void begin(r)} />;
  } else if (phase === "entering") {
    body = (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 px-4 text-center">
        <h1 className="sr-only">กำลังเข้าสอบ</h1>
        {loadError ? (
          <div role="alert" className="w-full rounded-xl border border-danger-200 bg-danger-50 p-5 text-danger-800">
            <p className="font-medium">{loadError}</p>
            <Button variant="secondary" className="mt-3" onClick={() => attemptId && void loadPaper(attemptId, sessionId)}>
              ลองใหม่
            </Button>
          </div>
        ) : (
          <div role="status" className="flex items-center gap-3 text-ink-muted">
            <Spinner className="size-6 text-brand-600" />
            <span>กำลังเข้าสอบ…</span>
          </div>
        )}
      </main>
    );
  } else if (phase === "locked") {
    body = <LockScreen remainingMs={remainingMs} unlocksUsed={state?.unlocks_used ?? 0} maxUnlocks={state?.max_unlocks ?? 0} onUnlock={unlock} />;
  } else if (phase === "suspended") {
    body = <SuspendedScreen reinstated={reinstated} />;
  } else if (phase === "finished") {
    body = <FinishedScreen submittedAt={state?.submitted_at ?? state?.server_now ?? null} timedOut={timedOut} />;
  } else if (phase === "cancelled") {
    body = <CancelledScreen />;
  } else if (phase === "replaced") {
    body = <SessionReplacedScreen />;
  } else if (paper) {
    const items = paper.items;
    const item = items[Math.min(current, items.length - 1)];
    const answered = items.map((i) => {
      const a = answers[i.id];
      return i.type === "mcq" ? Boolean(a?.option_id) : Boolean(a?.text?.trim());
    });
    const flagged = items.map((i) => flags.includes(i.id));
    const numbers = (list: boolean[], want: boolean) => list.flatMap((v, i) => (v === want ? [i + 1] : []));
    const blocked = timeUp || submitBusy;
    const jump = (i: number) => {
      setCurrent(i);
      setSubmitOpen(false);
      window.scrollTo({ top: 0 });
    };
    body = (
      <div className="min-h-dvh bg-slate-50">
        <ExamTopBar
          subject={paper.exam.subject_name}
          title={paper.exam.title}
          status={autosave.status}
          remainingMs={remainingMs}
          unlocksUsed={state?.unlocks_used ?? 0}
          maxUnlocks={state?.max_unlocks ?? 0}
        />
        <div className="mx-auto grid max-w-6xl gap-4 px-4 py-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="min-w-0 space-y-4">
            {timeUp ? (
              <p role="alert" className="rounded-lg border border-pending-200 bg-pending-50 px-4 py-3 font-medium text-pending-800">
                หมดเวลา กำลังส่งข้อสอบ…
              </p>
            ) : null}
            {item ? (
              <QuestionView
                key={item.id}
                item={item}
                index={items.indexOf(item)}
                total={items.length}
                answer={answers[item.id]}
                flagged={flagged[items.indexOf(item)]}
                disabled={blocked}
                onChange={(v, slow) => change(item, v, slow)}
                onToggleFlag={() => toggleFlag(item.id)}
              />
            ) : null}
            <div className="flex gap-2 sm:justify-between">
              <Button variant="secondary" size="lg" className="flex-1 sm:flex-none" disabled={current <= 0 || blocked} onClick={() => jump(current - 1)}>
                ข้อก่อนหน้า
              </Button>
              <Button variant="secondary" size="lg" className="flex-1 sm:flex-none" disabled={current >= items.length - 1 || blocked} onClick={() => jump(current + 1)}>
                ข้อถัดไป
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-2 lg:hidden">
              <Button variant="secondary" size="lg" onClick={() => setSheet(true)}>
                ข้อทั้งหมด
              </Button>
              <Button size="lg" disabled={blocked} onClick={() => setSubmitOpen(true)}>
                ส่งข้อสอบ
              </Button>
            </div>
          </div>
          <aside className="min-w-0 space-y-3 lg:sticky lg:top-28 lg:self-start">
            <QuestionNavigator
              count={items.length}
              currentIndex={current}
              answered={answered}
              flagged={flagged}
              open={sheet}
              onClose={() => setSheet(false)}
              onSelect={(i) => {
                setCurrent(i);
                window.scrollTo({ top: 0 });
              }}
              disabled={blocked}
            />
            {/* The wrapper hides it: Button sets its own display, which would win over "hidden". */}
            <div className="hidden lg:block">
              <Button size="lg" className="w-full" disabled={blocked} onClick={() => setSubmitOpen(true)}>
                ส่งข้อสอบ
              </Button>
            </div>
          </aside>
        </div>
        <SubmitDialog
          open={submitOpen}
          total={items.length}
          unanswered={numbers(answered, false)}
          flagged={numbers(flagged, true)}
          busy={submitBusy}
          error={submitError}
          onJump={jump}
          onConfirm={() => void submit()}
          onCancel={() => {
            setSubmitOpen(false);
            setSubmitError(null);
          }}
        />
      </div>
    );
  } else {
    body = null;
  }

  return (
    <div data-attempt-id={attemptId ?? ""} data-phase={phase}>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
      {body}
    </div>
  );
}
