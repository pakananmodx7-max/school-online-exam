import { testEnv } from "./env";
import type { TestUser } from "./supabase";

/** Minimal browser stand-in: keeps cookies, sends Origin like a same-site page would. */
export class Browser {
  private cookies = new Map<string, string>();
  readonly setCookieHeaders: string[] = [];

  private store(response: Response) {
    for (const header of response.headers.getSetCookie()) {
      this.setCookieHeaders.push(header);
      const [pair, ...attrs] = header.split(";");
      const index = pair.indexOf("=");
      const name = pair.slice(0, index).trim();
      const value = pair.slice(index + 1).trim();
      const expired = attrs.some((a) => /^\s*max-age=0\s*$/i.test(a)) || value === "";
      if (expired) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  async request(
    path: string,
    init: { method?: string; json?: unknown; form?: FormData; origin?: string | null; headers?: Record<string, string> } = {},
  ): Promise<Response> {
    const headers: Record<string, string> = { ...(init.headers || {}) };
    if (this.cookies.size > 0) {
      headers.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    }
    const method = init.method ?? (init.json !== undefined || init.form ? "POST" : "GET");
    if (method !== "GET" && init.origin !== null) headers.origin = init.origin ?? testEnv.appUrl;
    if (init.json !== undefined) headers["content-type"] = "application/json";

    const response = await fetch(testEnv.appUrl + path, {
      method,
      headers,
      body: init.form ?? (init.json !== undefined ? JSON.stringify(init.json) : undefined),
      redirect: "manual",
    });
    this.store(response);
    return response;
  }

  async login(user: Pick<TestUser, "identifier" | "password">) {
    return this.request("/api/auth/login", { json: { identifier: user.identifier, password: user.password } });
  }

  hasSession() {
    return [...this.cookies.keys()].some((k) => k.includes("auth-token"));
  }
}

export async function loggedIn(user: Pick<TestUser, "identifier" | "password">): Promise<Browser> {
  const browser = new Browser();
  const response = await browser.login(user);
  if (response.status !== 200) throw new Error(`login failed with ${response.status}: ${await response.text()}`);
  return browser;
}

export function location(response: Response): string | null {
  const value = response.headers.get("location");
  return value ? new URL(value, testEnv.appUrl).pathname : null;
}
