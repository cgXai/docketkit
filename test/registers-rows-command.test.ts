import { describe, expect, it } from "vitest";
import { registersCommand } from "../src/registers/command.ts";
import { boardJson, fakeIo, showBoard } from "./fake.ts";

/** A roster with one active and one closed owner. */
const ROSTER = ["| Owner | State |", "|---|---|", "| alice | active |", "| bob | closed |", ""].join("\n");

/** The history the commands read, as the fake answers it. */
const LOG = "git log --reverse --format=%cs%x09%s --end-of-options main";

/** The command that resolves `hash` to its subject in the checkout. */
function shown(hash: string): string {
  return `git show -s --format=%s --end-of-options ${hash}^{commit}`;
}

/** What git and the board answer for the registers below. */
const GIT = {
  [LOG]: { stdout: "2026-11-01\tfix: old\n2026-12-01\tfix: one\n" },
  [shown("3c3c3c3c3")]: { stdout: "fix: one\n" },
  [shown("0abc123de")]: { status: 128, stderr: "fatal: bad revision\n" },
  [showBoard("main", "board.json")]: { stdout: boardJson({ 7: ["measure the cold start of the parser", "two"] }) },
};

/** Registers the law runs over: settled ones, and ones holding every way a row is not settled. */
const REGISTERS: readonly string[] = [
  ["| Id | Owner | Disposition |", "|---|---|---|", "| A1 | alice | commit fix: one |", "| A2 | | rejected: not ours |", ""].join("\n"),
  [
    "| Tally | Rows |",
    "|---|---|",
    "| major | 2 |",
    "",
    "| Id | Owner | Disposition | Commit | Note |",
    "|---|---|---|---|---|",
    "| B1 | alice | commit fix: one | 3c3c3c3c3, 0abc123de | |",
    "| B2 | bob | open | | |",
    '| B3 | | step #7 1 "measure the cold start" | | |',
    "| B4 | carol | waits: the vendor | | |",
    "| B5 | alice | fixed | | |",
    "| B5 | alice | commit fix: old | | |",
    "| B6 | alice | commit fix: none | | not landed |",
    "| B7 | alice | step #7 9 | | |",
    "| B8 | | open | | |",
    "| B9 | alice | rejected: half of it | | b: the rest |",
    "",
  ].join("\n"),
];

/** Each command the law compares, with the options it takes before the register. */
const COMMANDS: readonly (readonly string[])[] = [
  ["status"],
  ["check"],
  ["check", "--closed"],
  ["check", "--since", "2026-11-15"],
  ["tsv", "run-1"],
  ["status", "--board", "/b", "main", "board.json"],
  ["check", "--closed", "--board", "/b", "main", "board.json"],
];

/** The rows file `rows` prints for a register, as the command itself writes it. */
function rowsOf(register: string): string {
  const fake = fakeIo({}, { "/r/REGISTER.md": register });
  expect([registersCommand(fake.io, "/r/docketkit", ["rows", "/r/REGISTER.md"]), fake.err()]).toEqual([0, ""]);
  return fake.out();
}

/** A command's exit code, stdout and stderr, over these files. */
function ran(files: Readonly<Record<string, string>>, args: readonly string[]): readonly [number, string, string] {
  const fake = fakeIo(GIT, files);
  return [registersCommand(fake.io, "/r/docketkit", args), fake.out(), fake.err()];
}

describe("registersCommand rows", () => {
  it("prints a register's findings as canonical rows", () => {
    const register = ["| Id | Owner | Disposition |", "|---|---|---|", "| A1 | alice | commit fix: one |", ""].join("\n");
    expect(rowsOf(register)).toBe('{"format":"docketkit-rows","version":1,"skipped":[]}\n{"id":"A1","line":3,"owner":"alice","disposition":{"kind":"commit","subject":"fix: one"},"commits":[],"after":[],"beside":[]}\n');
  });
  it("prints no row of a register holding a problem, only its problems", () => {
    const register = ["| Id | Disposition |", "|---|---|", "| A1 | open |", "| A2 | open | x |", ""].join("\n");
    expect(ran({ "/r/REGISTER.md": register }, ["rows", "/r/REGISTER.md"])).toEqual([1, "/r/REGISTER.md: line 4: 3 cells, the header has 2\n", "error: 1 problem(s) in /r/REGISTER.md, listed above\n"]);
  });
  it("refuses a relative path, a file it cannot read, options and other arguments", () => {
    expect([ran({}, ["rows", "REGISTER.md"]), ran({}, ["rows", "/r/REGISTER.md"]), ran({}, ["rows", "--rows", "/r/REGISTER.md"]), ran({}, ["rows"])]).toEqual([
      [2, "", "error: REGISTER.md is not an absolute path (see: /r/docketkit --help)\n"],
      [1, "", "error: cannot read /r/REGISTER.md: no such file\n"],
      [2, "", "error: expected: status, check, tsv, normalise, rows, close, record, link, history or query, with its arguments (see: /r/docketkit --help)\n"],
      [2, "", "error: expected: status, check, tsv, normalise, rows, close, record, link, history or query, with its arguments (see: /r/docketkit --help)\n"],
    ]);
  });
});

describe("registersCommand --rows", () => {
  // The reader-equivalence law: every command reads a register's rows file as it reads the
  // register, line for line, but for the file it names and for the hint of a row out of form,
  // since normalise reads a Markdown register.
  it.each(REGISTERS.flatMap((register, index) => COMMANDS.map((command) => [index, command.join(" "), register, command] as const)))("reads register %i's rows as the register itself, %s", (_index, _name, register, command) => {
    const [name, ...options] = command;
    const tail = name === "tsv" ? [String(options.at(0)), ...options.slice(1)] : options;
    const run = name === "tsv" ? tail.slice(0, 1) : [];
    const rest = name === "tsv" ? tail.slice(1) : tail;
    const files = { "/r/REGISTER.md": register, "/r/rows.jsonl": rowsOf(register), "/r/ROSTER.md": ROSTER };
    const markdown = ran(files, [String(name), ...rest, ...run, "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]);
    const rows = ran(files, [String(name), ...rest, "--rows", ...run, "/r/rows.jsonl", "/r/ROSTER.md", "/c", "main"]);
    const same = (text: string): string => text.replaceAll("/r/docketkit normalise /r/REGISTER.md /c", "/r/docketkit --help").replaceAll("/r/REGISTER.md", "/r/rows.jsonl");
    expect(rows).toEqual([markdown[0], same(markdown[1]), same(markdown[2])]);
  });
  it("points a row out of form to the forms, not to normalise", () => {
    const register = ["| Id | Owner | Disposition |", "|---|---|---|", "| A1 | alice | fixed |", ""].join("\n");
    expect(ran({ "/r/rows.jsonl": rowsOf(register), "/r/ROSTER.md": ROSTER }, ["check", "--rows", "/r/rows.jsonl", "/r/ROSTER.md", "/c", "main"])).toEqual([1, "line 3 A1: fixed: not in a form (see: /r/docketkit --help)\n", "error: 1 finding(s) not settled in /r/rows.jsonl, listed above\n"]);
  });
  it("refuses a Markdown register read as rows, naming its problems", () => {
    const register = ["| Id | Disposition |", "|---|---|", "| A1 | open |", ""].join("\n");
    expect(ran({ "/r/REGISTER.md": register, "/r/ROSTER.md": ROSTER }, ["status", "--rows", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"])).toEqual([1, "/r/REGISTER.md: line 1: not JSON\n/r/REGISTER.md: line 2: not JSON\n/r/REGISTER.md: line 3: not JSON\n", "error: 3 problem(s) in /r/REGISTER.md, listed above\n"]);
  });
  it("refuses --rows given twice, and with normalise", () => {
    expect([ran({}, ["check", "--rows", "--rows", "/r/rows.jsonl", "/r/ROSTER.md", "/c", "main"]), ran({}, ["normalise", "--rows", "/r/rows.jsonl", "/c"])]).toEqual([
      [2, "", "error: --rows given twice (see: /r/docketkit --help)\n"],
      [2, "", "error: expected: status, check, tsv, normalise, rows, close, record, link, history or query, with its arguments (see: /r/docketkit --help)\n"],
    ]);
  });
  // A rows file holds each cell up to twice and its keys: it reads up to 8 MiB, where a register stops at 1 MiB.
  it("reads a rows file past a register's limit, up to its own of 8 MiB", () => {
    const header = '{"format":"docketkit-rows","version":1,"skipped":[]}\n';
    const line = (index: number, text: string): string => `${JSON.stringify({ id: `A${String(index)}`, line: index + 3, owner: "alice", disposition: { kind: "rejected", reason: "kept" }, commits: [], after: [text], beside: [text] })}\n`;
    const cell = "x".repeat(1000);
    const big = header + Array.from({ length: 2000 }, (_unused, index) => line(index, cell)).join("");
    const bigger = header + Array.from({ length: 4300 }, (_unused, index) => line(index, cell)).join("");
    expect([Buffer.byteLength(big) > 2 ** 20 * 3, Buffer.byteLength(bigger) > 2 ** 20 * 8]).toEqual([true, true]);
    expect(ran({ "/r/rows.jsonl": big, "/r/ROSTER.md": ROSTER }, ["check", "--rows", "/r/rows.jsonl", "/r/ROSTER.md", "/c", "main"])).toEqual([0, "check: 2000 finding(s), each in its form, landed, filed, rejected or with an active owner\n", ""]);
    expect(ran({ "/r/rows.jsonl": bigger, "/r/ROSTER.md": ROSTER }, ["check", "--rows", "/r/rows.jsonl", "/r/ROSTER.md", "/c", "main"])).toEqual([1, "", "error: cannot read /r/rows.jsonl: larger than 8 MiB\n"]);
    expect(ran({ "/r/REGISTER.md": big, "/r/ROSTER.md": ROSTER }, ["check", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"])).toEqual([1, "", "error: cannot read /r/REGISTER.md: larger than 1 MiB\n"]);
  });
});
