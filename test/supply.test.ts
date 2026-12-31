import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("pnpm's development settings", () => {
  // Decided 2026-12-31: the audit passes over these three moderate advisories of the development tools only, whose
  // patched releases are younger than a week, until an override takes those releases; nothing else is passed over.
  it("pass over exactly the three advisories of the development tools, and set nothing else", () => {
    const lines = readFileSync(resolve(import.meta.dirname, "..", "pnpm-workspace.yaml"), "utf8")
      .split("\n")
      .filter((line) => line !== "" && !line.startsWith("#"));
    expect(lines).toStrictEqual(["auditConfig:", "  ignoreGhsas:", "    - GHSA-69rp-mmxg-f33g", "    - GHSA-p9q2-3w37-w9wr", "    - GHSA-x3pc-7mcg-p4r2"]);
  });
});
