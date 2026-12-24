import { escaped } from "./escaped.ts";

/** A mebibyte, the unit of the read limits. */
const MIB = 2 ** 20;

/**
 * The most bytes a file read holds, by the kind of file read: a file larger is refused, not held
 * whole. The register of equivalent mutants is held below half its limit by a test.
 */
export const READ_LIMITS = {
  /**
   * Stryker's JSON report, which holds every source and every mutant at about 700 bytes a mutant:
   * 256 MiB holds hundreds of thousands of mutants, far more than a package of this size has. It grows with the
   * code, not with time.
   */
  report: 256 * MIB,
  /**
   * Every other text: a register, a roster and the register of equivalent mutants are hand-written
   * Markdown or text of a few kilobytes to some tens. A register grows only through its review's
   * fixes and stops with them, so a review whose register nears 1 MiB is split into parts.
   */
  text: MIB,
} as const;

/** One of the read limits. */
export type ReadLimit = (typeof READ_LIMITS)[keyof typeof READ_LIMITS];

/** Why a file was not read: one cause each, so that a message names the one that happened. */
export type Unread =
  | { readonly kind: "missing" }
  | { readonly kind: "denied" }
  | { readonly kind: "not a regular file" }
  | { readonly kind: "too large"; readonly limit: ReadLimit }
  | { readonly kind: "failed"; readonly code: string };

/** A file read: its text, or why it was not read. */
export type Read = { readonly kind: "text"; readonly text: string } | Unread;

/** The words of why a file was not read, as a message names them after its path. */
export function unreadCause(unread: Unread): string {
  switch (unread.kind) {
    case "missing":
      return "no such file";
    case "denied":
      return "permission denied";
    case "not a regular file":
      return "not a regular file";
    case "too large":
      return `larger than ${String(unread.limit / MIB)} MiB`;
    case "failed":
      return `the system said ${escaped(unread.code, 40)}`;
  }
}

/** What a command that ran gave back. */
export interface Outcome {
  /** Its exit code; 1 when it could not start or was killed. */
  readonly status: number;
  /** Its standard output. */
  readonly stdout: string;
  /** Its standard error. */
  readonly stderr: string;
}

/** The world a command acts on: the real process in `bin.ts`, a fake in the tests. */
export interface Io {
  /** Runs a command in a directory, with variables added to its environment. */
  readonly run: (command: string, args: readonly string[], options: RunOptions) => Outcome;
  /** The text of a regular file of at most `limit` bytes, a link followed, or why it was not read. */
  readonly read: (path: string, limit: ReadLimit) => Read;
  /** Writes to standard output. */
  readonly out: (text: string) => void;
  /** Writes to standard error. */
  readonly err: (text: string) => void;
}

/** How a command runs. */
export interface RunOptions {
  /** Its working directory. */
  readonly cwd: string;
}

/** Writes one `error:` line and returns the exit code it means. */
export function fail(io: Io, reason: string, code: 1 | 2): 1 | 2 {
  io.err(`error: ${reason}\n`);
  return code;
}
