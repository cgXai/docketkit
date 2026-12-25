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
  /**
   * A file of canonical rows (`rows.ts`): a register's rows hold each cell once or twice (`after` and
   * `beside`) and their keys, a few times the Markdown's bytes, so 8 MiB holds a register at its own
   * limit; the same ceiling as one file of the store.
   */
  rows: 8 * MIB,
  /**
   * One review's file of the store: about 230 KB for a review of 200 findings at six events each,
   * so 8 MiB is some 35 times a large review; a file that reaches it is not one review's.
   */
  store: 8 * MIB,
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

/** A directory listed: the names of its entries, sorted, or why it was not listed. */
export type Listing = { readonly kind: "names"; readonly names: readonly string[] } | { readonly kind: "missing" } | { readonly kind: "denied" } | { readonly kind: "not a directory" } | { readonly kind: "failed"; readonly code: string };

/** Why a file was not written, or `undefined` when it was. */
export type Unwritten = { readonly kind: "denied" } | { readonly kind: "failed"; readonly code: string } | undefined;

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

/** The words of why a directory was not listed, as a message names them after its path. */
export function unlistedCause(listing: Exclude<Listing, { readonly kind: "names" }>): string {
  switch (listing.kind) {
    case "not a directory":
      return "not a directory";
    case "missing":
    case "denied":
    case "failed":
      return unreadCause(listing);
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
  /** The names in a directory, sorted, a link followed, or why it was not listed. */
  readonly list: (path: string) => Listing;
  /** Replaces a file's text whole, its directories made first, so that a reader sees the old text or the new, never a part. */
  readonly write: (path: string, text: string) => Unwritten;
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
