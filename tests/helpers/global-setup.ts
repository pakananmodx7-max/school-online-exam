import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { testEnv } from "./env";

let server: ChildProcess | undefined;

async function waitFor(url: string, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { redirect: "manual" });
      if (response.status < 500) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`App server did not start at ${url}`);
}

export async function setup() {
  if (process.env.TEST_APP_URL) return; // use an already running server

  const root = path.resolve(__dirname, "../..");
  if (!fs.existsSync(path.join(root, ".next", "BUILD_ID"))) {
    throw new Error('No production build found. Run "npm run build" before "npm test".');
  }
  server = spawn("npx", ["next", "start", "-p", String(testEnv.appPort), "-H", "127.0.0.1"], {
    cwd: root,
    env: { ...process.env, NODE_ENV: "production" },
    stdio: ["ignore", "ignore", "inherit"],
    detached: true,
  });
  await waitFor(`${testEnv.appUrl}/login`, 60_000);
}

export async function teardown() {
  if (server?.pid) {
    try {
      process.kill(-server.pid, "SIGTERM");
    } catch {
      /* already gone */
    }
  }
}
