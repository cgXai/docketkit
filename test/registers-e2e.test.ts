import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/**
 * `docketkit` through its launcher, against real git. The scratch repository is made
 * with git's configuration cut off (`GIT_CONFIG_GLOBAL`, `GIT_CONFIG_NOSYSTEM`, hooks off) and
 * fixed dates. The tool itself removes every `GIT_*` variable from the commands it starts, so
 * its own git reads only `HOME` and `XDG_CONFIG_HOME`, set to the scratch directory, and the
 * machine's system configuration, which no variable left to it can cut off.
 */

/** The launcher, which names itself in every hint. */
const BIN = resolve(import.meta.dirname, "../docketkit");

/** A path as a shell reads it back whole, single-quoted: the test's own rule, not the tool's. */
function quoted(path: string): string {
  return `'${path.replaceAll("'", "'\\''")}'`;
}

/**
 * A path as the tool prints it in an error line or a TSV field: each backslash written twice, as its escape of `\`
 * writes it (a Windows path holds them; a POSIX one none). The rule as a literal of the test, not the tool's function.
 */
function printed(path: string): string {
  return path.replaceAll("\\", "\\\\");
}

/** The launcher as the tool names it: bare when it holds only characters a shell reads as they are, else quoted. */
const NAMED = /^[\w@%+=:,./-]+$/u.test(BIN) ? BIN : quoted(BIN);

/** The test's directory, whose name holds a space and a quote, as a user's path may. */
let scratch = "";
/** Its repository. */
let repo = "";
/** Its register. */
let registerPath = "";
/** Its roster. */
let rosterPath = "";
/** The short hash of the second commit. */
let second = "";

/** Runs git in the scratch repository with no configuration but the test's, and a fixed date. */
function git(args: readonly string[], date = "2026-12-01T10:00:00+0000"): string {
  const ran = spawnSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", ...args], {
    cwd: repo,
    encoding: "utf8",
    env: { PATH: process.env["PATH"] ?? "", HOME: scratch, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "", GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
  });
  expect([ran.status, ran.stderr]).toEqual([0, ""]);
  return ran.stdout;
}

/** Runs the launcher from `cwd`, with only the scratch directory as home. */
function run(args: readonly string[], cwd = scratch): readonly [number | null, string, string] {
  const ran = spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: "utf8", env: { PATH: process.env["PATH"] ?? "", HOME: scratch, XDG_CONFIG_HOME: scratch, TMPDIR: scratch } });
  return [ran.status, ran.stdout, ran.stderr];
}

beforeEach(() => {
  scratch = join(mkdtempSync(join(tmpdir(), "docketkit-e2e-")), "a b'c");
  repo = join(scratch, "repo");
  mkdirSync(repo, { recursive: true });
  mkdirSync(join(scratch, "sub"));
  git(["init", "-q", "-b", "main"]);
  git(["commit", "-q", "--allow-empty", "-m", "fix: one"]);
  git(["commit", "-q", "--allow-empty", "-m", "fix: two"], "2026-12-03T10:00:00+0000");
  second = git(["rev-parse", "--short=9", "HEAD"]).trim();
  expect(second).toMatch(/^[0-9a-f]{9}$/u);
  registerPath = join(scratch, "REGISTER.md");
  rosterPath = join(scratch, "ROSTER.md");
  writeFileSync(registerPath, ["| Id | Owner | Disposition | Commit |", "|---|---|---|---|", "| A1 | p | commit fix: one |  |", "| A2 | p | open |  |", `| A3 |  | applied | ${second} |`, ""].join("\n"));
  writeFileSync(rosterPath, ["| Owner | State |", "|---|---|", "| p | active |", ""].join("\n"));
});
afterEach(() => {
  rmSync(resolve(scratch, ".."), { recursive: true, force: true });
});

describe("the tool, through its launcher and real git", () => {
  it("prints its usage for --help", () => {
    const [status, stdout, stderr] = run(["--help"]);
    expect([status, stdout.split("\n")[0], stderr]).toEqual([0, `usage: ${NAMED} status [--board <checkout> <ref> <path>]... [--since <YYYY-MM-DD>] [--rows | --store <dir>] <register> <roster> <checkout> <ref> [<checkout> <ref>]...`, ""]);
  });
  it("prints the status of a register on a real history", () => {
    expect(run(["status", registerPath, rosterPath, repo, "main"])).toEqual([
      0,
      ["landed 1, open 2, no active owner 1, filed 0, rejected 0", "landed A1 p commit fix: one", "open A2 p open", "open A3 (no owner) applied", "no active owner A3 (no owner)", ""].join("\n"),
      "",
    ]);
  });
  it("prints the table of a register on a real history, the landing's date git's", () => {
    expect(run(["tsv", "r", registerPath, rosterPath, repo, "main"])).toEqual([0, ["run\tid\towner\tstate\tcommitter date\tcheckout\tref", `r\tA1\tp\tlanded\t2026-12-01\t${printed(repo)}\tmain`, "r\tA2\tp\topen\t\t\t", "r\tA3\t\topen\t\t\t", ""].join("\n"), ""]);
  });
  it("proposes from a real git, the hash resolved to its subject", () => {
    expect(run(["normalise", registerPath, repo])).toEqual([0, ["in its form 2, proposed 1, left 0", "line 5 A3: applied -> commit fix: two", ""].join("\n"), ""]);
  });
  it("refuses a row out of its form, with a hint that runs as printed from another directory", () => {
    const hint = `${NAMED} normalise ${quoted(registerPath)} ${quoted(repo)}`;
    expect(run(["check", registerPath, rosterPath, repo, "main"])).toEqual([1, `line 5 A3: applied: not in a form (see: ${hint})\n`, `error: 1 finding(s) not settled in ${printed(registerPath)}, listed above\n`]);
    const ran = spawnSync("sh", ["-c", hint], { cwd: join(scratch, "sub"), encoding: "utf8", env: { PATH: process.env["PATH"] ?? "", HOME: scratch, XDG_CONFIG_HOME: scratch, TMPDIR: scratch } });
    expect([ran.status, ran.stdout, ran.stderr]).toEqual([0, ["in its form 2, proposed 1, left 0", "line 5 A3: applied -> commit fix: two", ""].join("\n"), ""]);
  });
  it("files a step only where a board committed in a real repository holds it", () => {
    mkdirSync(join(repo, "plan"), { recursive: true });
    writeFileSync(join(repo, "plan/board.json"), JSON.stringify({ cards: [{ id: 7, tasks: [{ title: "one" }, { title: "two" }] }] }));
    git(["add", "plan/board.json"]);
    git(["commit", "-q", "-m", "docs: a board"], "2026-12-04T10:00:00+0000");
    const steps = join(scratch, "STEPS.md");
    writeFileSync(steps, ["| Id | Owner | Disposition |", "|---|---|---|", '| B1 | p | step #7 2 "two" |', "| B2 | p | step #7 3 |", ""].join("\n"));
    expect(run(["status", "--board", repo, "main", "plan/board.json", steps, rosterPath, repo, "main"])).toEqual([
      0,
      ["landed 0, open 1, no active owner 0, filed 1, rejected 0", "open B2 p step #7 3 (not on the boards named)", 'filed B1 p step #7 2 "two"', ""].join("\n"),
      "",
    ]);
  });
  it("records a register into a store on disk, queries it, and closes it once settled", () => {
    const store = join(scratch, "store");
    const file = join(store, "findings", "parser", "2026", "2026-12-23-parser.jsonl");
    expect(run(["record", "--store", store, "--at", "2026-12-23T10:00:00Z", "parser", "2026-12-23-parser", registerPath])).toEqual([0, "record: 2026-12-23-parser: 3 new, 0 changed, 0 absent\n", ""]);
    expect([readFileSync(join(store, "docketkit-store.json"), "utf8"), readdirSync(join(store, "findings", "parser", "2026")), readFileSync(file, "utf8").split("\n").length]).toEqual(['{"format":"docketkit-store","version":1}\n', ["2026-12-23-parser.jsonl"], 4]);
    expect(run(["query", "--store", store, "--state", "open"])[1].split("\n").map((line) => line.split("\t")[0])).toEqual(["finding", "2026-12-23-parser/A2", ""]);
    expect(run(["close", "--store", store, "--at", "2026-12-23T11:00:00Z", "2026-12-23-parser", rosterPath, repo, "main"])[0]).toBe(1);
    writeFileSync(registerPath, ["| Id | Owner | Disposition |", "|---|---|---|", "| A1 | p | commit fix: one |", "| A2 | p | rejected: not ours |", "| A3 | p | commit fix: two |", ""].join("\n"));
    expect(run(["record", "--store", store, "--at", "2026-12-24T10:00:00Z", "parser", "2026-12-23-parser", registerPath])).toEqual([0, "record: 2026-12-23-parser: 0 new, 3 changed, 0 absent\n", ""]);
    expect(run(["close", "--store", store, "--at", "2026-12-24T11:00:00Z", "2026-12-23-parser", rosterPath, repo, "main"])).toEqual([0, "check --closed: 3 finding(s), each landed, filed or rejected\nclose: 2026-12-23-parser closed\n", ""]);
    expect([run(["export", "--store", store, "--format", "csv"])[1].split("\r\n").length, readdirSync(join(store, "findings", "parser", "2026"))]).toEqual([5, ["2026-12-23-parser.jsonl"]]);
  });
  it("begins a store in a directory that exists and is empty", () => {
    const store = join(scratch, "empty");
    mkdirSync(store);
    expect([run(["record", "--store", store, "--at", "2026-12-23T10:00:00Z", "parser", "2026-12-23-parser", registerPath]), readdirSync(store)]).toEqual([[0, "record: 2026-12-23-parser: 3 new, 0 changed, 0 absent\n", ""], ["docketkit-store.json", "findings"]]);
  });
  it("names a checkout git cannot read", () => {
    // git's own words, the same since git 1.8.
    expect(run(["normalise", registerPath, join(scratch, "sub")])).toEqual([1, "", `error: cannot read the git repository ${printed(join(scratch, "sub"))}: fatal: not a git repository (or any of the parent directories): .git\n`]);
  });
});
