import { spawnSync } from "node:child_process";
import { closeSync, constants, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Io, Listing, Outcome, Read, ReadLimit, Unread, Unwritten } from "./io.ts";

/** The code of an error node gives, or `unknown` when it carries none. */
function codeOf(error: unknown): string {
  return typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" ? error.code : "unknown";
}

/** Why the system refused a file, from the error node gives: its code, kept when no cause names it. */
export function unreadOf(error: unknown): Exclude<Unread, { readonly kind: "too large" }> {
  const code = codeOf(error);
  switch (code) {
    case "ENOENT":
    case "ENOTDIR":
      return { kind: "missing" };
    case "EACCES":
    case "EPERM":
      return { kind: "denied" };
    case "EISDIR":
      return { kind: "not a regular file" };
    default:
      return { kind: "failed", code };
  }
}

/**
 * A file's text, read through one descriptor so that what is checked is what is read: opened
 * without blocking (a FIFO waits for no writer), refused unless a regular file, and refused
 * larger than `limit` by its size before it is read, so that it is never held whole. A file
 * that grows between its size and its read is read as it then is; a register, a roster or a
 * report is not written while the tool reads it.
 */
function readBounded(path: string, limit: ReadLimit): Read {
  const descriptor = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(descriptor);
    if (!stat.isFile()) {
      return { kind: "not a regular file" };
    }
    return stat.size > limit ? { kind: "too large", limit } : { kind: "text", text: readFileSync(descriptor, "utf8") };
  } finally {
    closeSync(descriptor);
  }
}

/** Why the system refused a write or a listing, from the error node gives: denied, or its code kept. */
export function refusalOf(error: unknown): { readonly kind: "denied" } | { readonly kind: "failed"; readonly code: string } {
  const code = codeOf(error);
  return code === "EACCES" || code === "EPERM" ? { kind: "denied" } : { kind: "failed", code };
}

/** Whether a directory stands at `path`, read through a link; nothing there, or nothing readable, is not one. */
export function directoryAt(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Why the system refused a write over `path`, from the error node gives and whether a directory stands there: a
 * directory is the cause whatever code the system gave, the same on every system (Windows refuses a rename over a
 * directory as access denied, where POSIX says EISDIR); any other refusal as `refusalOf` reads it.
 */
export function writeRefusalOf(error: unknown, directory: boolean): Exclude<Unwritten, undefined> {
  return directory ? { kind: "failed", code: "EISDIR" } : refusalOf(error);
}

/** The names of a directory, sorted in UTF-16 order, or why it was not listed: a file in its place is not a directory. */
function listed(path: string): Listing {
  try {
    if (!statSync(path).isDirectory()) {
      return { kind: "not a directory" };
    }
    return { kind: "names", names: readdirSync(path).toSorted() };
  } catch (error) {
    const code = codeOf(error);
    return code === "ENOENT" || code === "ENOTDIR" ? { kind: "missing" } : refusalOf(error);
  }
}

/**
 * A file's text replaced whole: written beside it under a name of its own, then renamed over it,
 * which a reader sees at once, so that no read meets half a file; its directories made first. A
 * write that fails leaves the old file, and removes what stands beside it under that name, a
 * leftover of a write that stopped included, so that the next write can succeed.
 */
function written(path: string, text: string, pid: number): Unwritten {
  const beside = `${path}.tmp-${String(pid)}`;
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(beside, text, { flag: "wx" });
    renameSync(beside, path);
    return undefined;
  } catch (error) {
    try {
      rmSync(beside);
    } catch {
      // Nothing stands beside it: its directory could not be made. The error kept is the write's.
    }
    return writeRefusalOf(error, directoryAt(path));
  }
}

/** What a command ended with, as a run returns it: no status (a signal ended it) is 1; one that did not start is 1 with its error's words. */
export function outcomeOf(result: { readonly error?: Error | undefined; readonly status: number | null; readonly stdout: string; readonly stderr: string }): Outcome {
  if (result.error !== undefined) {
    return { status: 1, stdout: "", stderr: result.error.message };
  }
  return { status: result.status ?? 1, stdout: result.stdout, stderr: result.stderr };
}

/** Where the real process writes. */
type Outputs = Pick<Io, "out" | "err">;

/** The environment without git's own variables, which a hook would pass on to a command. */
export function withoutGit(environment: Readonly<NodeJS.ProcessEnv>): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(environment).filter(([name]) => !name.startsWith("GIT_")));
}

/** The real process: its commands run in `environment`, without git's own variables. */
export function processIo(environment: Readonly<NodeJS.ProcessEnv>, outputs: Outputs): Io {
  return {
    ...outputs,
    run: (command, args, options) => {
      return outcomeOf(spawnSync(command, [...args], { cwd: options.cwd, env: withoutGit(environment), encoding: "utf8", maxBuffer: 2 ** 28 }));
    },
    read: (path, limit) => {
      try {
        return readBounded(path, limit);
      } catch (error) {
        return unreadOf(error);
      }
    },
    list: listed,
    write: (path, text) => written(path, text, process.pid),
  };
}
