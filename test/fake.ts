import type { Io, Listing, Outcome, Read, ReadLimit, Unread, Unwritten } from "../src/io.ts";

/** A command that ran: its words and its directory. */
export interface Call {
  /** The command and its arguments, separated by spaces. */
  readonly line: string;
  /** Its working directory. */
  readonly cwd: string;
}

/** A fake file read: its text, refused larger than `limit` bytes as the real read refuses it, the cause it is given, or missing when it is not listed. */
export function readOf(file: string | Unread | undefined, limit: ReadLimit): Read {
  if (file === undefined) {
    return { kind: "missing" };
  }
  if (typeof file !== "string") {
    return file;
  }
  return Buffer.byteLength(file) > limit ? { kind: "too large", limit } : { kind: "text", text: file };
}

/**
 * A fake directory listing: the names one level under `path` among the files held, sorted, a
 * directory being any prefix of a file's path; missing when no file is under it, and not a
 * directory when a file is at it.
 */
export function listOf(paths: readonly string[], path: string): Listing {
  if (paths.includes(path)) {
    return { kind: "not a directory" };
  }
  const names = new Set(paths.filter((file) => file.startsWith(`${path}/`)).map((file) => String(file.slice(path.length + 1).split("/")[0])));
  return names.size === 0 ? { kind: "missing" } : { kind: "names", names: [...names].toSorted() };
}

/**
 * A fake world: what each command answers (success and no output unless listed), and the files.
 */
export function fakeIo(
  answers: Readonly<Record<string, Partial<Outcome>>>,
  files: Readonly<Record<string, string | Unread>> = {},
  refusals: Readonly<Record<string, Unwritten>> = {},
): {
  readonly io: Io;
  readonly calls: Call[];
  readonly lines: () => readonly string[];
  readonly out: () => string;
  readonly err: () => string;
  readonly files: () => Readonly<Record<string, string | Unread>>;
} {
  const calls: Call[] = [];
  const texts = { out: "", err: "" };
  const held = new Map(Object.entries(files));
  return {
    calls,
    lines: () => calls.map((call) => call.line),
    out: () => texts.out,
    err: () => texts.err,
    files: () => Object.fromEntries(held),
    io: {
      run: (command, args, options) => {
        const line = [command, ...args].join(" ");
        calls.push({ line, cwd: options.cwd });
        return { status: 0, stdout: "", stderr: "", ...answers[line] };
      },
      read: (path, limit) => readOf(held.get(path), limit),
      list: (path) => {
        // A path held as a missing, denied or failed read stands for a directory the system does not
        // list: gone since its parent was listed, or refused.
        const entry = held.get(path);
        return typeof entry === "object" && (entry.kind === "missing" || entry.kind === "denied" || entry.kind === "failed") ? entry : listOf([...held.keys()], path);
      },
      write: (path, text) => {
        const refused = refusals[path];
        if (refused === undefined) {
          held.set(path, text);
        }
        return refused;
      },
      out: (text) => {
        texts.out += text;
      },
      err: (text) => {
        texts.err += text;
      },
    },
  };
}

/** A board as a board's tool writes one: each card's number, with that many steps titled `step <n>`, or with these titles. */
export function boardJson(cards: Readonly<Record<number, number | readonly string[]>>): string {
  const titles = (steps: number | readonly string[]): readonly string[] => (typeof steps === "number" ? Array.from({ length: steps }, (_unused, index) => `step ${String(index + 1)}`) : steps);
  return JSON.stringify({ cards: Object.entries(cards).map(([id, steps]) => ({ id: Number(id), tasks: titles(steps).map((title) => ({ title })) })) });
}

/** The command that reads the board at `path` of `ref`. */
export function showBoard(ref: string, path: string): string {
  return `git show --end-of-options ${ref}:${path}`;
}
