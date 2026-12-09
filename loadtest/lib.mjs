// Shared helpers for the load-test scripts. Node 20+.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const dataDir = join(here, ".data");
export const statePath = join(dataDir, "state.json");

export function need(name) {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing environment variable ${name}`);
    process.exit(2);
  }
  return value;
}

/**
 * Load tests create hundreds of fake accounts and a lot of traffic, so they
 * must never reach the real system. The caller has to name the host on
 * purpose, and hosts listed in production-hosts.txt are always refused.
 */
export function guardTarget(appUrl) {
  const host = new URL(appUrl).hostname.toLowerCase();
  const listPath = join(here, "production-hosts.txt");
  const blocked = existsSync(listPath)
    ? readFileSync(listPath, "utf8").split("\n").map((l) => l.trim().toLowerCase()).filter((l) => l && !l.startsWith("#"))
    : [];
  if (blocked.includes(host)) {
    console.error(`Refusing: ${host} is listed in loadtest/production-hosts.txt`);
    process.exit(2);
  }
  if ((process.env.LOADTEST_CONFIRM_HOST || "").toLowerCase() !== host) {
    console.error(`Refusing: set LOADTEST_CONFIRM_HOST=${host} to confirm this is a staging system, not production.`);
    process.exit(2);
  }
  return host;
}

export function loadState() {
  if (!existsSync(statePath)) {
    console.error("No loadtest/.data/state.json yet. Run: node loadtest/seed.mjs accounts");
    process.exit(2);
  }
  return JSON.parse(readFileSync(statePath, "utf8"));
}

export function saveState(state) {
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(statePath, JSON.stringify(state, null, 2), { mode: 0o600 });
}

export const studentCode = (n) => `lt${String(n).padStart(5, "0")}`;

/** A browser stand-in for the app's own API: keeps cookies, sends Origin. */
export class Session {
  constructor(appUrl) {
    this.appUrl = appUrl.replace(/\/$/, "");
    this.cookies = new Map();
  }

  async call(path, { method, json } = {}) {
    const headers = {};
    if (this.cookies.size) headers.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    const verb = method ?? (json !== undefined ? "POST" : "GET");
    if (verb !== "GET") headers.origin = this.appUrl;
    if (json !== undefined) headers["content-type"] = "application/json";
    const response = await fetch(this.appUrl + path, {
      method: verb,
      headers,
      body: json !== undefined ? JSON.stringify(json) : undefined,
      redirect: "manual",
    });
    for (const header of response.headers.getSetCookie()) {
      const pair = header.split(";")[0];
      const index = pair.indexOf("=");
      const name = pair.slice(0, index).trim();
      const value = pair.slice(index + 1).trim();
      if (value === "" || /max-age=0/i.test(header)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    let body = null;
    try {
      body = await response.json();
    } catch {
      // not JSON
    }
    return { status: response.status, data: body?.data, error: body?.error };
  }

  /** Like call, but a status other than the expected one stops the script. */
  async must(path, init = {}, expected = [200, 201]) {
    const r = await this.call(path, init);
    if (!expected.includes(r.status)) {
      throw new Error(`${init.method ?? (init.json !== undefined ? "POST" : "GET")} ${path} -> ${r.status} ${JSON.stringify(r.error)}`);
    }
    return r.data;
  }

  async login(identifier, password) {
    await this.must("/api/auth/login", { json: { identifier, password } }, [200]);
    return this;
  }
}

export async function pool(items, size, worker) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        await worker(items[index], index);
      }
    }),
  );
}

/**
 * The option a simulated student ends up choosing for an item. The k6 script
 * and verify.mjs both use this, so the database can be checked against what
 * was sent without k6 having to write anything down. Keep the two in sync.
 */
export function fnv1a(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}
export function finalChoice(code, itemId, optionIds) {
  const sorted = [...optionIds].sort();
  return sorted[fnv1a(`${code}:${itemId}`) % sorted.length];
}
