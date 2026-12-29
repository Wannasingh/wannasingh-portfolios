import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Unit tests (jsdom). Browser E2E is Playwright (e2e/), load is k6 (load/).
export default defineConfig({
  // tsconfig keeps JSX for Next.js ("preserve"); tests compile it with the automatic runtime.
  oxc: { jsx: { runtime: "automatic" } },
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "jsdom",
    globals: false,
    setupFiles: ["./vitest.setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    restoreMocks: true,
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov", "clover"],
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/**/*.d.ts", "src/**/*.test.{ts,tsx}"],
    },
  },
});
