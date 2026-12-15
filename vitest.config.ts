import { defineConfig } from "vitest/config";
import path from "node:path";
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname) } },
  test: { include: ["tests/**/*.test.ts"], testTimeout: 60_000, hookTimeout: 60_000, env: { MOCK_MODE: "true", PILOT_START: "2026-12-14", PILOT_END: "2026-12-18", DATABASE_URL: "", PGLITE_DIR: "memory", QUIET: "true" } },
});
