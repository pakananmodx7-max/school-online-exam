"use client";

import Script from "next/script";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, errorText, hardNavigate } from "@/lib/client/api";

type LoginResult = { role: "academic_admin" | "teacher" | "student"; must_change_password: boolean };

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, options: Record<string, unknown>) => string;
      reset: (id?: string) => void;
    };
  }
}

const HOME = { academic_admin: "/admin", teacher: "/teacher", student: "/student" } as const;

export function LoginForm({ turnstileSiteKey }: { turnstileSiteKey: string }) {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [scriptReady, setScriptReady] = useState(false);
  const widgetRef = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);

  useEffect(() => {
    if (!turnstileSiteKey || !scriptReady || !widgetRef.current || widgetId.current || !window.turnstile) return;
    widgetId.current = window.turnstile.render(widgetRef.current, {
      sitekey: turnstileSiteKey,
      callback: (value: string) => setToken(value),
      "expired-callback": () => setToken(""),
      "error-callback": () => setToken(""),
    });
  }, [turnstileSiteKey, scriptReady]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const result = await api<LoginResult>("/api/auth/login", {
      body: { identifier, password, turnstile_token: token || undefined },
    });
    if (result.ok) {
      // Full navigation so the new session cookie is used by the server render.
      hardNavigate(result.data.must_change_password ? "/change-password" : HOME[result.data.role]);
      return;
    }
    setError(errorText(result.error));
    setBusy(false);
    if (widgetId.current && window.turnstile) {
      window.turnstile.reset(widgetId.current);
      setToken("");
    }
  }

  const waitingForTurnstile = Boolean(turnstileSiteKey) && !token;

  return (
    <form onSubmit={onSubmit} className="mt-6 space-y-4">
      {turnstileSiteKey ? (
        <Script
          src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
          strategy="afterInteractive"
          onReady={() => setScriptReady(true)}
        />
      ) : null}
      <div>
        <label htmlFor="identifier" className="block text-sm font-medium">
          รหัสนักเรียน หรือ อีเมล
        </label>
        <input
          id="identifier"
          name="identifier"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-200"
        />
      </div>
      <div>
        <label htmlFor="password" className="block text-sm font-medium">
          รหัสผ่าน
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-200"
        />
      </div>
      {turnstileSiteKey ? <div ref={widgetRef} /> : null}
      {error ? (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={busy || waitingForTurnstile}
        className="w-full rounded-md bg-blue-700 px-3 py-2 font-medium text-white hover:bg-blue-800 disabled:opacity-60"
      >
        {busy ? "กำลังเข้าสู่ระบบ…" : "เข้าสู่ระบบ"}
      </button>
    </form>
  );
}
