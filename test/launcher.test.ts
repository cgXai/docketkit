import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/** The launcher under test. */
const LAUNCHER = resolve(import.meta.dirname, "../docketkit");

/** The clone's entry as the launcher names it: under its directory's physical path, as `pwd -P` gives it. */
const ENTRY = join(realpathSync(dirname(LAUNCHER)), "src/bin.ts");

/** The test's own directory. */
let scratch = "";
beforeEach(() => {
  // Its real path: the launcher resolves its own directory physically, as `pwd -P` gives it.
  scratch = realpathSync(mkdtempSync(join(tmpdir(), "docketkit-launcher-")));
});
afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

/** A directory holding only a `node` that prints `version` and the arguments it was given, one per line. */
function fakeNode(version: string): string {
  const bin = join(scratch, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "node"), `#!/bin/sh\nif [ "$1" = --version ]; then echo ${version}; exit 0; fi\nprintf '%s\\n' "$@"\n`);
  chmodSync(join(bin, "node"), 0o755);
  return bin;
}

/** Runs `launcher` with `args` and only `path` as PATH, the shell's own directory after it. */
function run(launcher: string, path: string, args: readonly string[] = []): readonly [number | null, string, string] {
  const ran = spawnSync("/bin/sh", [launcher, ...args], { encoding: "utf8", env: { PATH: `${path}:/usr/bin:/bin` } });
  return [ran.status, ran.stdout, ran.stderr];
}

describe("the launcher", () => {
  it("refuses with no node on PATH, running nothing", () => {
    // A PATH of only the tools the launcher runs before it looks for node, wherever the system keeps a node of its own.
    const tools = join(scratch, "tools");
    mkdirSync(tools);
    for (const tool of ["dirname", "readlink"]) {
      symlinkSync(spawnSync("/bin/sh", ["-c", `command -v ${tool}`], { encoding: "utf8" }).stdout.trim(), join(tools, tool));
    }
    // An emulation first proves it took effect: no node is found on that PATH.
    expect(spawnSync("/bin/sh", ["-c", "command -v node"], { env: { PATH: tools } }).status).not.toBe(0);
    const ran = spawnSync("/bin/sh", [LAUNCHER], { encoding: "utf8", env: { PATH: tools } });
    expect([ran.status, ran.stdout, ran.stderr]).toEqual([2, "", "error: docketkit: no node on PATH (see: node --version)\n"]);
  });
  it.each([["v22.17.9"], ["v21.99.0"], ["garbage"]])("refuses node %s, older than 22.18 or unread", (version) => {
    expect(run(LAUNCHER, fakeNode(version))).toEqual([2, "", `error: docketkit: node ${version} is older than 22.18 (see: node --version)\n`]);
  });
  it("refuses a node that prints no version", () => {
    expect(run(LAUNCHER, fakeNode(""))).toEqual([2, "", "error: docketkit: node of unknown version is older than 22.18 (see: node --version)\n"]);
  });
  it.each([["v22.18.0"], ["v22.19.1"], ["v23.0.0"], ["v24.12.0"]])("runs the clone's entry with node %s, naming itself first", (version) => {
    expect(run(LAUNCHER, fakeNode(version), ["status", "a b"])).toEqual([0, `${ENTRY}\n${LAUNCHER}\nstatus\na b\n`, ""]);
  });
  it("follows a link to itself, absolute or relative, and names the link as it was run", () => {
    const node = fakeNode("v24.0.0");
    symlinkSync(LAUNCHER, join(scratch, "absolute"));
    symlinkSync("absolute", join(scratch, "chained"));
    const entry = ENTRY;
    expect([run(join(scratch, "absolute"), node), run(join(scratch, "chained"), node)]).toEqual([
      [0, `${entry}\n${join(scratch, "absolute")}\n`, ""],
      [0, `${entry}\n${join(scratch, "chained")}\n`, ""],
    ]);
  });
  it("runs the built entry where no source is, as in an installed package", () => {
    const node = fakeNode("v24.0.0");
    const installed = join(scratch, "pkg");
    mkdirSync(installed);
    writeFileSync(join(installed, "docketkit"), spawnSync("cat", [LAUNCHER], { encoding: "utf8" }).stdout);
    expect(run(join(installed, "docketkit"), node)).toEqual([0, `${join(installed, "dist/bin.js")}\n${join(installed, "docketkit")}\n`, ""]);
  });
});
