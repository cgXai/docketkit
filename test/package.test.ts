import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/** The package's manifest, as published. */
const MANIFEST = resolve(import.meta.dirname, "../package.json");

/** The launcher the manifest names as its command, which npm looks for beside it. */
const LAUNCHER = resolve(import.meta.dirname, "../docketkit");

/** The test's own directory. */
let scratch = "";
beforeEach(() => {
  scratch = realpathSync(mkdtempSync(join(tmpdir(), "docketkit-package-")));
});
afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

describe("the package's manifest", () => {
  // npm cleans at publish what `npm pkg fix` rewrites, and warns of each: a manifest it leaves unchanged publishes as written.
  it("is left unchanged by npm pkg fix", () => {
    copyFileSync(MANIFEST, join(scratch, "package.json"));
    copyFileSync(LAUNCHER, join(scratch, "docketkit"));
    const ran = spawnSync("npm", ["pkg", "fix"], { cwd: scratch, encoding: "utf8", shell: process.platform === "win32", env: { PATH: process.env["PATH"] ?? "", HOME: scratch, npm_config_cache: join(scratch, "cache"), npm_config_userconfig: join(scratch, "npmrc"), npm_config_update_notifier: "false" } });
    expect([ran.status, ran.stderr]).toEqual([0, ""]);
    expect(readFileSync(join(scratch, "package.json"), "utf8")).toBe(readFileSync(MANIFEST, "utf8"));
  });
});
