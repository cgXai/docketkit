import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/** A file of the repository, as committed. */
function text(path: string): string {
  return readFileSync(resolve(import.meta.dirname, "..", path), "utf8");
}

/** Each system Node names, as the README and the CI runners name it. */
const SYSTEMS: Readonly<Record<string, readonly [string, string]>> = { linux: ["Linux", "ubuntu-latest"], darwin: ["macOS", "macos-latest"], win32: ["Windows", "windows-latest"] };

describe("the systems the package runs on", () => {
  // One fact in three places: the manifest's `os`, the README's sentence and the runners CI tests on.
  it("are the same in the manifest, the README and the runners its tests run on", () => {
    const manifest: unknown = JSON.parse(text("package.json"));
    const os = typeof manifest === "object" && manifest !== null && "os" in manifest && Array.isArray(manifest.os) ? manifest.os.map(String) : [];
    const named = os.map((system) => SYSTEMS[system] ?? [system, system]);
    const words = named.map(([word]) => word);
    const listed = words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1) ?? ""}` : words.join("");
    const runners = /^ {8}os: \[(.*)\]$/mu.exec(text(".github/workflows/ci.yml"))?.[1]?.split(", ") ?? [];
    expect([os.length > 0, runners, text("README.md").replaceAll("\n", " ").includes(`It runs on ${listed}, which its tests run on,`)]).toStrictEqual([true, named.map(([, runner]) => runner), true]);
  });
});
