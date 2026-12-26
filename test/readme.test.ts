import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FEWEST_WORDS } from "../src/registers/status.ts";

/** The README, as a reader sees it. */
const README = readFileSync(resolve(import.meta.dirname, "../README.md"), "utf8");

/** The launcher the demo's `docketkit` stands for. */
const LAUNCHER = resolve(import.meta.dirname, "../docketkit");

/** The fenced block of `language` that opens first after the line `after`, or the empty text when there is none. */
function blockAfter(after: string, language: string): string {
  const start = README.indexOf(`\n${after}\n`);
  const open = `\n\`\`\`${language}\n`;
  const from = start === -1 ? -1 : README.indexOf(open, start);
  const to = from === -1 ? -1 : README.indexOf("\n```\n", from + open.length);
  return to === -1 ? "" : README.slice(from + open.length, to + 1);
}

/** The demo's script, its `docketkit` the launcher of this tree. */
const DEMO = blockAfter("This demo works in an empty directory:", "sh");

/** The demo's two runs, `status` then `check`, as the README writes them. */
const RUNS = DEMO.split("\n").filter((line) => line.startsWith("docketkit "));

/** The test's empty directory. */
let scratch = "";
beforeEach(() => {
  scratch = realpathSync(mkdtempSync(join(tmpdir(), "docketkit-readme-")));
});
afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

/**
 * Runs `script` with the `sh` found on PATH in the scratch directory, with no git configuration but the script's own: the
 * demo is a POSIX shell script, which a system without /bin/sh runs with the sh it has (Git's, on Windows).
 */
function sh(script: string): readonly [number | null, string, string] {
  const ran = spawnSync("sh", ["-c", script], {
    cwd: scratch,
    encoding: "utf8",
    env: { PATH: process.env["PATH"] ?? "", HOME: scratch, XDG_CONFIG_HOME: scratch, TMPDIR: scratch, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
  });
  return [ran.status, ran.stdout, ran.stderr];
}

describe("the README", () => {
  it("holds a demo of a setup and two runs of the tool", () => {
    expect([DEMO.split("\n").filter((line) => line !== "").length, RUNS.map((line) => line.split(" ")[1])]).toEqual([6, ["status", "check"]]);
  });
  it("prints what it says the demo prints, exit codes included", () => {
    const tool = [process.execPath, LAUNCHER].map((path) => `'${path.replaceAll("'", "'\\''")}'`).join(" ");
    const setup = DEMO.split("\n").filter((line) => !line.startsWith("docketkit ")).join("\n");
    expect(sh(setup)).toEqual([0, "", ""]);
    const [status, check] = RUNS.map((line) => sh(line.replace(/^docketkit /u, `${tool} `)));
    expect(status).toEqual([0, blockAfter("`status` prints the following and exits 0:", "text"), ""]);
    expect(README).toContain("`check` prints `line 4 F2: open: bob is closed`, then a one-line `error:` summary on stderr, and exits 1.");
    // The register's path as the demo gives it, "$PWD/REGISTER.md": the directory as the demo's sh hands it to a program,
    // read back by Node itself. Git's sh on Windows writes $PWD as /tmp/… and hands a program C:/…, where Node writes C:\….
    const node = `'${process.execPath.replaceAll("'", "'\\''")}'`;
    const [pwdStatus, pwd] = sh(`${node} -e 'process.stdout.write(process.argv[1])' "$PWD"`);
    expect(pwdStatus).toBe(0);
    expect(check).toEqual([1, "line 4 F2: open: bob is closed\n", `error: 1 finding(s) not settled in ${pwd}/REGISTER.md, listed above\n`]);
  });
  it("states the fewest words a step's quote holds as the code fixes it", () => {
    expect(README).toContain(`Each quote must be at least ${String(FEWEST_WORDS)} words long, or the whole title`);
  });
});
