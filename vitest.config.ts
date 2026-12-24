import { defineConfig } from "vitest/config";

// 100% everywhere; the entries (src/bin.ts and the development check's src/dev/bin.ts) only wire the real process.
export default defineConfig({
  test: {
    allowOnly: false,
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
