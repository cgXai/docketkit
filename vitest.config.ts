import { defineConfig } from "vitest/config";

// 100% everywhere; the entries (src/bin.ts and the development check's src/dev/bin.ts) only wire the real process.
export default defineConfig({
  test: {
    allowOnly: false,
    // A limit only against a hang: a minute, far above any test's run under load, so that no verdict depends on the
    // machine's load (vitest's default of 5 s could turn a correct end-to-end test red on a busy runner).
    testTimeout: 60_000,
    hookTimeout: 60_000,
    include: ["test/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/bin.ts", "src/dev/bin.ts"],
      reporter: ["text", "json-summary"],
      thresholds: { lines: 100, branches: 100, functions: 100, statements: 100 },
    },
  },
});
