import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: import.meta.dirname,
  timeout: 120_000,
  workers: 1,
  use: {
    baseURL: "http://localhost:4173",
    viewport: { width: 1440, height: 900 },
    launchOptions: { executablePath: process.env.CHROME_PATH },
  },
  webServer: { command: "npx vite preview --config demo/vite.config.ts --port 4173", cwd: "..", port: 4173 },
});
