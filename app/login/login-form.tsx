"use client";

import Script from "next/script";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { Alert } from "@/components/ui/states";
import { inputCls, labelCls } from "@/components/ui/styles";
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
  const [showPassword, setShowPassword] = useState(false);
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
    <form onSubmit={onSubmit} className="mt-6 space-y-4" noValidate={false}>
      {turnstileSiteKey ? (
        <Script
          src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
          strategy="afterInteractive"
          onReady={() => setScriptReady(true)}
        />
      ) : null}
      <TextField
        id="identifier"
        name="identifier"
        label="รหัสนักเรียน หรือ อีเมล"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        required
        value={identifier}
        onChange={(e) => setIdentifier(e.target.value)}
      />
      <div>
        <label htmlFor="password" className={labelCls}>
          รหัสผ่าน
        </label>
        <div className="relative">
          <input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={`${inputCls} pr-20`}
          />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            aria-pressed={showPassword}
            aria-label={showPassword ? "ซ่อนตัวอักษร" : "แสดงตัวอักษร"}
            className="absolute inset-y-0 right-1 my-1 rounded-md px-3 text-sm font-medium text-brand-700 hover:bg-brand-50"
          >
            {showPassword ? "ซ่อน" : "แสดง"}
          </button>
        </div>
      </div>
      {turnstileSiteKey ? <div ref={widgetRef} /> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      <Button type="submit" size="lg" className="w-full" busy={busy} busyLabel="กำลังเข้าสู่ระบบ…" disabled={waitingForTurnstile}>
        เข้าสู่ระบบ
      </Button>
    </form>
  );
}
