import { defineConfig } from "@playwright/test";

const port = Number(process.env.E2E_PORT || 3211);

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: "off",
    locale: "th-TH",
  },
  webServer: {
    // Needs `npm run build` and a running local Supabase.
    command: `npx next start -p ${port} -H 127.0.0.1`,
    url: `http://127.0.0.1:${port}/login`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
