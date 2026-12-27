import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/** The launcher under test, a Node script, run by the Node that runs the tests, as npm's shims run it. */
const LAUNCHER = resolve(import.meta.dirname, "../docketkit");

/** An entry that prints the arguments it was given after Node's own, one per line, then exits with `EXIT`. */
const ECHO = 'process.stdout.write(process.argv.slice(1).map((a) => a + "\\n").join(""));\nprocess.exitCode = Number(process.env["EXIT"] ?? "0");\n';

/** The test's own directory, by its real path, as the launcher resolves its own. */
let scratch = "";
beforeEach(() => {
  scratch = realpathSync(mkdtempSync(join(tmpdir(), "docketkit-launcher-")));
});
afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

/**
 * A copy of the launcher in `dir`, beside the package.json of a module package, as a clone and an installed package hold
 * it, and the entry the launcher picks there: `src/bin.ts` in a clone, `dist/bin.js` in an installed package.
 */
function layout(dir: string, entry: "src/bin.ts" | "dist/bin.js"): readonly [string, string] {
  mkdirSync(join(dir, entry, ".."), { recursive: true });
  writeFileSync(join(dir, "package.json"), '{"type":"module"}\n');
  copyFileSync(LAUNCHER, join(dir, "docketkit"));
  chmodSync(join(dir, "docketkit"), 0o755);
  writeFileSync(join(dir, entry), ECHO);
  return [join(dir, "docketkit"), join(dir, entry)];
}

/** A file to preload that makes the running Node report `version`, after proving it does: an emulation first proves it took effect. */
function reporting(version: string): string {
  const preload = join(scratch, `version-${version}.cjs`);
  writeFileSync(preload, `Object.defineProperty(process, "version", { value: ${JSON.stringify(version)} });\n`);
  const seen = spawnSync(process.execPath, ["--require", preload, "-p", "process.version"], { encoding: "utf8" });
  expect([seen.status, seen.stdout]).toEqual([0, `${version}\n`]);
  return preload;
}

/** Runs the launcher at `launcher` with `node`'s arguments first, then `args`, exiting with `exit` from the entry. */
function run(launcher: string, args: readonly string[] = [], node: readonly string[] = [], exit = "0"): readonly [number | null, string, string] {
  const ran = spawnSync(process.execPath, [...node, launcher, ...args], { encoding: "utf8", env: { PATH: process.env["PATH"] ?? "", EXIT: exit } });
  return [ran.status, ran.stdout, ran.stderr];
}

describe("the launcher", () => {
  it.each([["v22.17.9"], ["v21.99.0"], ["v20.12.0"], ["v9.0.0"]])("refuses node %s, older than 22.18, running nothing", (version) => {
    const [launcher] = layout(join(scratch, "clone"), "src/bin.ts");
    expect(run(launcher, ["status"], ["--require", reporting(version)])).toEqual([2, "", `error: docketkit: node ${version} is older than 22.18 (see: node --version)\n`]);
  });
  it.each([["v22.18.0"], ["v22.19.1"], ["v23.0.0"], ["v24.12.0"], ["v100.0.0"]])("runs the clone's entry with node %s, naming itself first", (version) => {
    const [launcher, entry] = layout(join(scratch, "clone"), "src/bin.ts");
    expect(run(launcher, ["status", "a b"], ["--require", reporting(version)])).toEqual([0, `${entry}\n${launcher}\nstatus\na b\n`, ""]);
  });
  it("runs the built entry where no source is, as in an installed package", () => {
    const [launcher, entry] = layout(join(scratch, "pkg"), "dist/bin.js");
    expect(run(launcher)).toEqual([0, `${entry}\n${launcher}\n`, ""]);
  });
  it("takes a directory named src/bin.ts for no source", () => {
    const [launcher, entry] = layout(join(scratch, "pkg"), "dist/bin.js");
    mkdirSync(join(scratch, "pkg", "src", "bin.ts"), { recursive: true });
    expect(run(launcher)).toEqual([0, `${entry}\n${launcher}\n`, ""]);
  });
  it("follows a link to itself, absolute or relative, and names the link as it was run", () => {
    const [launcher, entry] = layout(join(scratch, "clone"), "src/bin.ts");
    symlinkSync(launcher, join(scratch, "absolute"));
    symlinkSync("absolute", join(scratch, "chained"));
    expect([run(join(scratch, "absolute")), run(join(scratch, "chained"))]).toEqual([
      [0, `${entry}\n${join(scratch, "absolute")}\n`, ""],
      [0, `${entry}\n${join(scratch, "chained")}\n`, ""],
    ]);
  });
  it.each([["0"], ["1"], ["2"], ["3"]])("exits with the entry's own exit code %s", (exit) => {
    const [launcher, entry] = layout(join(scratch, "clone"), "src/bin.ts");
    expect(run(launcher, [], [], exit)).toEqual([Number(exit), `${entry}\n${launcher}\n`, ""]);
  });
  it("runs the entry in the process it was started as, never in a child of its own", () => {
    const [launcher] = layout(join(scratch, "clone"), "src/bin.ts");
    // The entry's parent is the test itself: a launcher that started a second Node would be its parent instead.
    writeFileSync(join(scratch, "clone", "src", "bin.ts"), 'process.stdout.write(String(process.ppid) + "\\n");\n');
    expect(run(launcher)).toEqual([0, `${String(process.pid)}\n`, ""]);
  });
  it("runs from PATH as npm installs it: through its first line and a link on POSIX, through npm's command shim on Windows", () => {
    const clone = join(scratch, "clone");
    const [, entry] = layout(clone, "src/bin.ts");
    // A package npm can install from its folder: a name, and the command's file.
    writeFileSync(join(clone, "package.json"), '{"name":"docketkit","version":"0.0.0","type":"module","bin":{"docketkit":"docketkit"}}\n');
    const outside = join(scratch, "outside");
    const windows = process.platform === "win32";
    const quiet = { PATH: process.env["PATH"] ?? "", HOME: scratch, npm_config_cache: join(scratch, "cache"), npm_config_userconfig: join(scratch, "npmrc"), npm_config_update_notifier: "false" };
    const installed = spawnSync("npm", ["install", "--prefix", outside, "--offline", "--no-audit", "--no-fund", "--ignore-scripts", clone], { encoding: "utf8", shell: windows, env: quiet });
    expect([installed.status, installed.stderr]).toEqual([0, ""]);
    const bin = join(outside, "node_modules", ".bin");
    const env = { ...quiet, PATH: `${bin}${delimiter}${join(process.execPath, "..")}${delimiter}${quiet.PATH}`, EXIT: "0" };
    const found = spawnSync("docketkit", ["y"], { encoding: "utf8", shell: windows, env });
    // The path Node gives the launcher: the link npm put on PATH on POSIX, the package's own file the shim runs on Windows.
    const self = windows ? join(outside, "node_modules", "docketkit", "docketkit") : join(bin, "docketkit");
    expect([found.status, found.stdout, found.stderr]).toEqual([0, `${entry}\n${self}\ny\n`, ""]);
  });
});
