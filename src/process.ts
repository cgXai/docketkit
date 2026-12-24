import { spawnSync } from "node:child_process";
import { closeSync, constants, fstatSync, openSync, readFileSync } from "node:fs";
import type { Io, Read, ReadLimit, Unread } from "./io.ts";

/** Why the system refused a file, from the error node gives: its code, kept when no cause names it. */
export function unreadOf(error: unknown): Unread {
  const code = typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" ? error.code : "unknown";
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
      const result = spawnSync(command, [...args], { cwd: options.cwd, env: withoutGit(environment), encoding: "utf8", maxBuffer: 2 ** 28 });
      if (result.error !== undefined) {
        return { status: 1, stdout: "", stderr: result.error.message };
      }
      return { status: result.status ?? 1, stdout: result.stdout, stderr: result.stderr };
    },
    read: (path, limit) => {
      try {
        return readBounded(path, limit);
      } catch (error) {
        return unreadOf(error);
      }
    },
  };
}
