import type { Io, Outcome, Read, ReadLimit, Unread } from "../src/io.ts";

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
 * A fake world: what each command answers (success and no output unless listed), and the files.
 */
export function fakeIo(answers: Readonly<Record<string, Partial<Outcome>>>, files: Readonly<Record<string, string | Unread>> = {}): {
  readonly io: Io;
  readonly calls: Call[];
  readonly lines: () => readonly string[];
  readonly out: () => string;
  readonly err: () => string;
} {
  const calls: Call[] = [];
  const texts = { out: "", err: "" };
  return {
    calls,
    lines: () => calls.map((call) => call.line),
    out: () => texts.out,
    err: () => texts.err,
    io: {
      run: (command, args, options) => {
        const line = [command, ...args].join(" ");
        calls.push({ line, cwd: options.cwd });
        return { status: 0, stdout: "", stderr: "", ...answers[line] };
      },
      read: (path, limit) => readOf(files[path], limit),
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
