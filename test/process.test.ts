import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { READ_LIMITS, unreadCause } from "../src/io.ts";
import { processIo, refusalOf, unreadOf, withoutGit } from "../src/process.ts";

/** The test's own directory. */
let scratch = "";
beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), "docketkit-test-"));
});
afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

describe("the real process", () => {
  /** The real process, whose outputs are not used. */
  function real(environment: NodeJS.ProcessEnv): ReturnType<typeof processIo> {
    return processIo(environment, { out: () => undefined, err: () => undefined });
  }
  it("removes git's variables only", () => {
    expect(withoutGit({ GIT_DIR: "x", PATH: "y", A_GIT_: "z" })).toEqual({ PATH: "y", A_GIT_: "z" });
  });
  it("runs a command in its directory, with its outputs, its environment and no git variable", () => {
    const code = "process.stdout.write(process.cwd() + '|' + process.env.KEPT + '|' + process.env.GIT_DIR); process.stderr.write('e'); process.exit(3)";
    // The test's own directory, by its real path, as every system's process.cwd() gives it back ("/" is a drive's root on Windows).
    const dir = realpathSync(scratch);
    const outcome = real({ GIT_DIR: "x", KEPT: "yes" }).run(process.execPath, ["-e", code], { cwd: dir });
    expect(outcome).toEqual({ status: 3, stdout: `${dir}|yes|undefined`, stderr: "e" });
  });
  it("gives 1 for a command that cannot start or is killed", () => {
    const io = real({});
    const missing = io.run("/no/such/command", [], { cwd: "/" });
    expect([missing.status, missing.stdout]).toEqual([1, ""]);
    expect(missing.stderr).toContain("ENOENT");
    expect(io.run(process.execPath, ["-e", "process.kill(process.pid, 'SIGKILL')"], { cwd: "/" }).status).toBe(1);
  });
  it("keeps an output of two megabytes", () => {
    const outcome = real({}).run(process.execPath, ["-e", "require('fs').writeSync(1, 'x'.repeat(2e6))"], { cwd: "/" });
    expect(outcome.stdout.length).toBe(2_000_000);
  });
  it("reads a file's text as UTF-8, and says when there is none", () => {
    writeFileSync(join(scratch, "text"), "\u00e9\n");
    expect([real({}).read(join(scratch, "text"), READ_LIMITS.text), real({}).read(join(scratch, "none"), READ_LIMITS.text)]).toStrictEqual([
      { kind: "text", text: "\u00e9\n" },
      { kind: "missing" },
    ]);
  });
  // Each limit is the one its kind names, and a read holds a file of its size, refusing one byte more.
  it("holds the limits the readers are derived to", () => {
    expect(READ_LIMITS).toStrictEqual({ report: 268_435_456, text: 1_048_576, rows: 8_388_608, store: 8_388_608 });
  });
  it.each([[READ_LIMITS.text], [READ_LIMITS.rows]])("reads a file of %i bytes whole, through a link, and refuses one byte more", (limit) => {
    const io = real({});
    writeFileSync(join(scratch, "full"), "x".repeat(limit));
    writeFileSync(join(scratch, "over"), "x".repeat(limit + 1));
    symlinkSync(join(scratch, "full"), join(scratch, "link"));
    expect([io.read(join(scratch, "full"), limit), io.read(join(scratch, "link"), limit), io.read(join(scratch, "over"), limit)]).toStrictEqual([
      { kind: "text", text: "x".repeat(limit) },
      { kind: "text", text: "x".repeat(limit) },
      { kind: "too large", limit },
    ]);
  });
  // A tracked input of the repository stays under half its limit, so that its growth is seen long before a read refuses it.
  it("finds the register of equivalent mutants under half its read limit", () => {
    // The repository's root as git gives it: a mutant runs in a copy of the package deeper in the tree.
    const top = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd: import.meta.dirname, env: withoutGit(process.env), encoding: "utf8" });
    expect([top.status, top.stderr]).toStrictEqual([0, ""]);
    expect(statSync(join(top.stdout.trim(), "mutants-equivalent.txt")).size < READ_LIMITS.text / 2).toBe(true);
  });
  it("closes every descriptor it opens, whatever it found", () => {
    const io = real({});
    mkdirSync(join(scratch, "dir"));
    writeFileSync(join(scratch, "file"), "a");
    writeFileSync(join(scratch, "over"), "x".repeat(READ_LIMITS.text + 1));
    const open = (): number => readdirSync("/dev/fd").length;
    const before = open();
    expect(["file", "dir", "over", "none"].map((name) => io.read(join(scratch, name), READ_LIMITS.text).kind)).toStrictEqual(["text", "not a regular file", "too large", "missing"]);
    expect(open()).toBe(before);
  });
  it("tells each cause of a file it cannot read apart", () => {
    const io = real({});
    mkdirSync(join(scratch, "dir"));
    writeFileSync(join(scratch, "file"), "a");
    writeFileSync(join(scratch, "closed"), "a");
    chmodSync(join(scratch, "closed"), 0o000);
    symlinkSync(join(scratch, "nowhere"), join(scratch, "dangling"));
    symlinkSync(join(scratch, "loop"), join(scratch, "loop"));
    expect(spawnSync("mkfifo", [join(scratch, "fifo")]).status).toBe(0);
    // An emulation first proves it took effect: the file is closed to this user.
    expect(() => readFileSync(join(scratch, "closed"))).toThrow(expect.objectContaining({ code: "EACCES", message: `EACCES: permission denied, open '${join(scratch, "closed")}'` }));
    expect(["dir", "fifo", "closed", "dangling", "file/under", "loop"].map((name) => io.read(join(scratch, name), READ_LIMITS.text))).toStrictEqual([
      { kind: "not a regular file" },
      { kind: "not a regular file" },
      { kind: "denied" },
      { kind: "missing" },
      { kind: "missing" },
      { kind: "failed", code: "ELOOP" },
    ]);
  });
  it.each([
    [{ kind: "missing" }, "no such file"],
    [{ kind: "denied" }, "permission denied"],
    [{ kind: "not a regular file" }, "not a regular file"],
    [{ kind: "too large", limit: READ_LIMITS.text }, "larger than 1 MiB"],
    [{ kind: "too large", limit: READ_LIMITS.report }, "larger than 256 MiB"],
    [{ kind: "failed", code: "EIO" }, "the system said EIO"],
    [{ kind: "failed", code: "E\u001b\n" }, "the system said E\\u001b\\u000a"],
  ] as const)("words %j as %j", (read, words) => {
    expect(unreadCause(read)).toBe(words);
  });
  it.each([
    [{ code: "EPERM" }, { kind: "denied" }],
    [{ code: "EISDIR" }, { kind: "not a regular file" }],
    [{ code: "EIO" }, { kind: "failed", code: "EIO" }],
    [{ code: 5 }, { kind: "failed", code: "unknown" }],
    ["text", { kind: "failed", code: "unknown" }],
    [null, { kind: "failed", code: "unknown" }],
    [undefined, { kind: "failed", code: "unknown" }],
  ])("reads the error %j as %j", (error, read) => {
    expect(unreadOf(error)).toStrictEqual(read);
  });
  it("lists a directory's names sorted, through a link, and tells each cause of one it cannot list apart", () => {
    const io = real({});
    mkdirSync(join(scratch, "dir"));
    writeFileSync(join(scratch, "dir", "b"), "");
    mkdirSync(join(scratch, "dir", "a"));
    writeFileSync(join(scratch, "dir", "C"), "");
    writeFileSync(join(scratch, "file"), "");
    mkdirSync(join(scratch, "closed"));
    chmodSync(join(scratch, "closed"), 0o000);
    symlinkSync(join(scratch, "dir"), join(scratch, "link"));
    symlinkSync(join(scratch, "loop"), join(scratch, "loop"));
    try {
      // An emulation first proves it took effect: the directory is closed to this user.
      expect(() => readdirSync(join(scratch, "closed"))).toThrow(expect.objectContaining({ code: "EACCES" }));
      expect(["dir", "link", "file", "none", "file/under", "closed", "loop"].map((name) => io.list(join(scratch, name)))).toStrictEqual([
        { kind: "names", names: ["C", "a", "b"] },
        { kind: "names", names: ["C", "a", "b"] },
        { kind: "not a directory" },
        { kind: "missing" },
        { kind: "missing" },
        { kind: "denied" },
        { kind: "failed", code: "ELOOP" },
      ]);
    } finally {
      // Reopened whatever the test found, so that its directory can be removed: Node 24 removes no directory closed to it.
      chmodSync(join(scratch, "closed"), 0o700);
    }
  });
  it("tells a refusal from each code the system gives: denied, or the code kept", () => {
    expect([refusalOf({ code: "EACCES" }), refusalOf({ code: "EPERM" }), refusalOf({ code: "EIO" }), refusalOf(new Error("no code"))]).toStrictEqual([{ kind: "denied" }, { kind: "denied" }, { kind: "failed", code: "EIO" }, { kind: "failed", code: "unknown" }]);
  });
  it("refuses to write over a leftover beside the file, then removes it, so that the next write succeeds", () => {
    const io = real({});
    const path = join(scratch, "file");
    writeFileSync(path, "old");
    writeFileSync(`${path}.tmp-${String(process.pid)}`, "a write that stopped");
    expect([io.write(path, "new"), readFileSync(path, "utf8"), readdirSync(scratch), io.write(path, "new"), readFileSync(path, "utf8"), readdirSync(scratch)]).toStrictEqual([
      { kind: "failed", code: "EEXIST" },
      "old",
      ["file"],
      undefined,
      "new",
      ["file"],
    ]);
  });
  it("replaces a file whole, its directories made first, leaving nothing beside it", () => {
    const io = real({});
    const path = join(scratch, "a", "b", "file");
    expect([io.write(path, "one\n"), readFileSync(path, "utf8"), io.write(path, "two\n"), readFileSync(path, "utf8"), readdirSync(join(scratch, "a", "b"))]).toStrictEqual([undefined, "one\n", undefined, "two\n", ["file"]]);
  });
  it("says a write the system refused, leaving the old file and nothing beside it", () => {
    const io = real({});
    mkdirSync(join(scratch, "closed"));
    writeFileSync(join(scratch, "closed", "file"), "old");
    chmodSync(join(scratch, "closed"), 0o500);
    writeFileSync(join(scratch, "plain"), "");
    mkdirSync(join(scratch, "dir"));
    try {
      // An emulation first proves it took effect: the directory takes no new file.
      expect(() => {
        writeFileSync(join(scratch, "closed", "new"), "");
      }).toThrow(expect.objectContaining({ code: "EACCES" }));
      expect([io.write(join(scratch, "closed", "file"), "new"), readFileSync(join(scratch, "closed", "file"), "utf8"), readdirSync(join(scratch, "closed")), io.write(join(scratch, "plain", "under"), "x"), io.write(join(scratch, "dir"), "x"), readdirSync(join(scratch, "dir"))]).toStrictEqual([
        { kind: "denied" },
        "old",
        ["file"],
        { kind: "failed", code: "EEXIST" },
        { kind: "failed", code: "EISDIR" },
        [],
      ]);
      // A rename refused leaves nothing beside the directory it could not replace.
      expect(readdirSync(scratch).toSorted()).toStrictEqual(["closed", "dir", "plain"]);
    } finally {
      chmodSync(join(scratch, "closed"), 0o700);
    }
  });
  it("is wired by the entry point: a usage error, then nothing left behind", () => {
    const bin = join(import.meta.dirname, "../src/bin.ts");
    const ran = spawnSync(process.execPath, [bin, "/x/docketkit", "other"], { encoding: "utf8", env: { TMPDIR: scratch } });
    expect([ran.status, ran.stdout, ran.stderr]).toEqual([2, "", "error: expected: status, check, tsv, normalise, rows, close, record, link, history or query, with its arguments (see: /x/docketkit --help)\n"]);
    expect(spawnSync("ls", [scratch], { encoding: "utf8" }).stdout).toBe("");
  });
});
