import { spawnSync } from "node:child_process";
import { chmodSync, closeSync, mkdirSync, openSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { READ_LIMITS, unreadCause } from "../src/io.ts";
import { directoryAt, outcomeOf, processIo, refusalOf, unreadOf, withoutGit, writeRefusalOf } from "../src/process.ts";

/** The test's own directory. */
let scratch = "";
beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), "docketkit-test-"));
});
afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

/** Whether the tests run on Windows, where an entry is closed by an access control entry rather than by its mode. */
const WINDOWS = process.platform === "win32";

/** The code the system gives for an entry closed to this user: Node reads Windows' access denied as EPERM. */
const DENIED = WINDOWS ? "EPERM" : "EACCES";

/** The security identifier of Everyone, the same in every language of Windows. */
const EVERYONE = "*S-1-1-0";

/**
 * Closes `path` to this user for `rights`, as each system closes an entry: on POSIX by its mode (none for reading, no
 * write for writing), on Windows by an entry denying Everyone those rights on that entry alone, its children untouched:
 * reading whole, writing as adding an entry.
 */
function close(path: string, rights: "read" | "write"): void {
  if (WINDOWS) {
    // Writing is denied as adding a file or a directory, as a mode without write does: Windows' generic write right also
    // holds the right to wait on the entry, without which it cannot even be listed.
    const ran = spawnSync("icacls", [path, "/deny", `${EVERYONE}:(${rights === "read" ? "R" : "WD,AD"})`], { encoding: "utf8" });
    expect([ran.status, ran.stderr]).toEqual([0, ""]);
  } else {
    chmodSync(path, rights === "read" ? 0o000 : 0o500);
  }
}

/** Opens `path` again whatever `close` did, so that its directory can be removed. */
function reopen(path: string): void {
  if (WINDOWS) {
    const ran = spawnSync("icacls", [path, "/remove:d", EVERYONE], { encoding: "utf8" });
    expect([ran.status, ran.stderr]).toEqual([0, ""]);
  } else {
    chmodSync(path, 0o700);
  }
}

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
  // Each case aimed by construction, the same on every system: a child ended by a signal has no status on POSIX, and
  // none on Windows, where a killed process keeps an exit code.
  it("reads a command's outcome: its status, 1 for none, and 1 with the error's words for one that did not start", () => {
    expect([
      outcomeOf({ error: undefined, status: 3, stdout: "o", stderr: "e" }),
      outcomeOf({ error: undefined, status: null, stdout: "o", stderr: "e" }),
      outcomeOf({ error: new Error("spawn x ENOENT"), status: null, stdout: "o", stderr: "e" }),
    ]).toStrictEqual([
      { status: 3, stdout: "o", stderr: "e" },
      { status: 1, stdout: "o", stderr: "e" },
      { status: 1, stdout: "", stderr: "spawn x ENOENT" },
    ]);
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
    // The next descriptor opened takes the lowest number free, on every system: one the reads left open would take it.
    const next = (): number => {
      const descriptor = openSync(join(scratch, "file"), "r");
      closeSync(descriptor);
      return descriptor;
    };
    const before = next();
    expect(["file", "dir", "over", "none"].map((name) => io.read(join(scratch, name), READ_LIMITS.text).kind)).toStrictEqual(["text", "not a regular file", "too large", "missing"]);
    expect(next()).toBe(before);
  });
  it("tells each cause of a file it cannot read apart", async () => {
    const io = real({});
    mkdirSync(join(scratch, "dir"));
    writeFileSync(join(scratch, "file"), "a");
    writeFileSync(join(scratch, "closed"), "a");
    close(join(scratch, "closed"), "read");
    symlinkSync(join(scratch, "nowhere"), join(scratch, "dangling"));
    symlinkSync(join(scratch, "loop"), join(scratch, "loop"));
    // A pipe as each system names one: a FIFO in the directory on POSIX, a named pipe on Windows, which has no FIFO in a
    // directory, listening before it is read.
    const server = createServer();
    const fifo = WINDOWS ? `\\\\.\\pipe\\docketkit-${String(process.pid)}` : join(scratch, "fifo");
    try {
      if (WINDOWS) {
        await new Promise<void>((listening) => server.listen(fifo, listening));
      } else {
        expect(spawnSync("mkfifo", [fifo]).status).toBe(0);
      }
      // An emulation first proves it took effect: the file is closed to this user.
      expect(() => readFileSync(join(scratch, "closed"))).toThrow(expect.objectContaining({ code: DENIED, message: `${DENIED}: ${WINDOWS ? "operation not permitted" : "permission denied"}, open '${join(scratch, "closed")}'` }));
      expect([join(scratch, "dir"), fifo, ...["closed", "dangling", "file/under", "loop"].map((name) => join(scratch, name))].map((path) => io.read(path, READ_LIMITS.text))).toStrictEqual([
        { kind: "not a regular file" },
        { kind: "not a regular file" },
        { kind: "denied" },
        { kind: "missing" },
        { kind: "missing" },
        { kind: "failed", code: "ELOOP" },
      ]);
    } finally {
      reopen(join(scratch, "closed"));
      if (server.listening) {
        await new Promise((closed) => server.close(closed));
      }
    }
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
    [{ code: "ENOENT" }, { kind: "missing" }],
    [{ code: "ENOTDIR" }, { kind: "missing" }],
    [{ code: "EACCES" }, { kind: "denied" }],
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
    close(join(scratch, "closed"), "read");
    symlinkSync(join(scratch, "dir"), join(scratch, "link"));
    symlinkSync(join(scratch, "loop"), join(scratch, "loop"));
    try {
      // An emulation first proves it took effect: the directory is closed to this user.
      expect(() => readdirSync(join(scratch, "closed"))).toThrow(expect.objectContaining({ code: DENIED }));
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
      reopen(join(scratch, "closed"));
    }
  });
  it("tells a refusal from each code the system gives: denied, or the code kept", () => {
    expect([refusalOf({ code: "EACCES" }), refusalOf({ code: "EPERM" }), refusalOf({ code: "EIO" }), refusalOf(new Error("no code"))]).toStrictEqual([{ kind: "denied" }, { kind: "denied" }, { kind: "failed", code: "EIO" }, { kind: "failed", code: "unknown" }]);
  });
  // Windows refuses a rename over a directory as access denied, where POSIX says EISDIR: the directory is the cause on both.
  it("tells a write refused over a directory as one, whatever code the system gave, and every other refusal as before", () => {
    expect([
      writeRefusalOf({ code: "EPERM" }, true),
      writeRefusalOf({ code: "EACCES" }, true),
      writeRefusalOf({ code: "EISDIR" }, true),
      writeRefusalOf({ code: "EPERM" }, false),
      writeRefusalOf({ code: "EACCES" }, false),
      writeRefusalOf({ code: "EEXIST" }, false),
    ]).toStrictEqual([
      { kind: "failed", code: "EISDIR" },
      { kind: "failed", code: "EISDIR" },
      { kind: "failed", code: "EISDIR" },
      { kind: "denied" },
      { kind: "denied" },
      { kind: "failed", code: "EEXIST" },
    ]);
  });
  it("sees a directory only where one stands, through a link, and nothing where nothing can be read", () => {
    mkdirSync(join(scratch, "dir"));
    writeFileSync(join(scratch, "file"), "");
    symlinkSync(join(scratch, "dir"), join(scratch, "link"));
    expect(["dir", "link", "file", "none", "file/under"].map((name) => directoryAt(join(scratch, name)))).toStrictEqual([true, true, false, false, false]);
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
    close(join(scratch, "closed"), "write");
    writeFileSync(join(scratch, "plain"), "");
    mkdirSync(join(scratch, "dir"));
    try {
      // An emulation first proves it took effect: the directory takes no new file.
      expect(() => {
        writeFileSync(join(scratch, "closed", "new"), "");
      }).toThrow(expect.objectContaining({ code: DENIED }));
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
      reopen(join(scratch, "closed"));
    }
  });
  it("is wired by the entry point: a usage error, then nothing left behind", () => {
    const bin = join(import.meta.dirname, "../src/bin.ts");
    const ran = spawnSync(process.execPath, [bin, "/x/docketkit", "other"], { encoding: "utf8", env: { TMPDIR: scratch } });
    expect([ran.status, ran.stdout, ran.stderr]).toEqual([2, "", "error: expected: status, check, tsv, normalise, rows, close, record, link, history or query, with its arguments (see: /x/docketkit --help)\n"]);
    expect(spawnSync("ls", [scratch], { encoding: "utf8" }).stdout).toBe("");
  });
});
