import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import { env } from "@/lib/env";

export const sessionCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
};

/**
 * The browser's address as the hosting platform reports it. Vercel overwrites
 * x-vercel-forwarded-for, x-real-ip and x-forwarded-for itself, so a client
 * cannot choose them there. Cloudflare's header is believed only when the
 * deployment says it sits behind Cloudflare (TRUST_CLOUDFLARE_IP=1), because
 * otherwise anyone could send it.
 */
export function clientIp(h: Headers): string {
  const first = (v: string | null) => (v || "").split(",")[0].trim();
  return (
    (process.env.TRUST_CLOUDFLARE_IP === "1" ? first(h.get("cf-connecting-ip")) : "") ||
    first(h.get("x-vercel-forwarded-for")) ||
    first(h.get("x-real-ip")) ||
    first(h.get("x-forwarded-for"))
  );
}

/** Browser address and user agent, forwarded to the database for audit rows only. */
export function clientMetaHeaders(h: Headers): Record<string, string> {
  const ip = clientIp(h);
  const out: Record<string, string> = {};
  if (ip) out["x-exam-client-ip"] = ip;
  const ua = h.get("user-agent");
  if (ua) out["x-exam-client-ua"] = ua.slice(0, 400);
  return out;
}

/**
 * Supabase client acting as the signed-in user (their JWT, subject to RLS).
 * The session lives in httpOnly cookies; no token is exposed to page scripts.
 */
export async function createUserClient() {
  const cookieStore = await cookies();
  const headerStore = await headers();

  return createServerClient(env.supabaseUrl, env.supabasePublishableKey, {
    cookieOptions: sessionCookieOptions,
    global: { headers: clientMetaHeaders(headerStore) },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, { ...options, ...sessionCookieOptions });
          }
        } catch {
          // Called from a Server Component, where cookies are read-only.
          // The proxy refreshes the session, so this is safe to ignore.
        }
      },
    },
  });
}
