import { describe, expect, it } from "vitest";
import { registersCommand } from "../src/registers/command.ts";
import { tsvField } from "../src/registers/tsv.ts";
import { boardJson, fakeIo, showBoard } from "./fake.ts";

/** A register of these rows, under an `Id | Owner | Disposition` header. */
function register(...rows: readonly string[]): string {
  return ["| Id | Owner | Disposition |", "|---|---|---|", ...rows, ""].join("\n");
}

/** A roster of these rows. */
function roster(...rows: readonly string[]): string {
  return ["| Owner | State |", "|---|---|", ...rows, ""].join("\n");
}

/** The history of `ref` the command reads, oldest first, as the fake answers it. */
function log(ref: string): string {
  return `git log --reverse --format=%cs%x09%s --end-of-options ${ref}`;
}

/** The header line of the table. */
const HEADER = "run\tid\towner\tstate\tcommitter date\tcheckout\tref";

/** A register's files the tests read. */
const FILES = {
  "/r/REGISTER.md": register(
    "| A1 | alice | commit fix: one |",
    "| A2 | bob | commit fix: two |",
    "| A3 | alice | commit fix: never made |",
    "| A4 |  | open |",
    '| A5 | dave | step #7 47 "step 47" |',
    "| A6 |  | rejected: held |",
    "| A7 | alice | **applied** |",
  ),
  "/r/ROSTER.md": roster("| alice | active |", "| bob | closed |"),
};

describe("registersCommand tsv", () => {
  it("says a subject found only before --since ambiguous, and dates a landing from that day on", () => {
    const fake = fakeIo({ [log("main")]: { stdout: "2026-11-30\tfix: one\n2026-11-30\tfix: two\n2026-12-03\tfix: two\n" } }, { "/r/REGISTER.md": register("| A1 |  | commit fix: one |", "| A2 |  | commit fix: two |"), "/r/ROSTER.md": roster() });
    expect([registersCommand(fake.io, "/r/docketkit", ["tsv", "--since", "2026-12-01", "r", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]), fake.out()]).toEqual([
      0,
      [HEADER, "r\tA1\t\tambiguous\t\t\t", "r\tA2\t\tlanded\t2026-12-03\t/c\tmain", ""].join("\n"),
    ]);
  });
  it("prints each row in the register's order, with the date and the ref a landed one first landed on", () => {
    const fake = fakeIo(
      {
        [log("main")]: { stdout: "2026-12-01\tchore: other\n2026-12-03\tfix: two\n2026-12-05\tfix: two\n" },
        [log("dev")]: { stdout: "2026-11-20\tfix: one\n2026-11-21\tfix: two\n" },
        [showBoard("main", "board.json")]: { stdout: boardJson({ 7: 47 }) },
      },
      FILES,
    );
    expect([registersCommand(fake.io, "/r/docketkit", ["tsv", "--board", "/b", "main", "board.json", "run 1", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main", "/p", "dev"]), fake.out(), fake.err(), fake.calls]).toEqual([
      0,
      [
        HEADER,
        "run 1\tA1\talice\tlanded\t2026-11-20\t/p\tdev",
        "run 1\tA2\tbob\tlanded\t2026-12-03\t/c\tmain",
        "run 1\tA3\talice\topen\t\t\t",
        "run 1\tA4\t\topen\t\t\t",
        "run 1\tA5\tdave\tfiled\t\t\t",
        "run 1\tA6\t\trejected\t\t\t",
        "run 1\tA7\talice\topen\t\t\t",
        "",
      ].join("\n"),
      "",
      [
        { line: showBoard("main", "board.json"), cwd: "/b" },
        { line: log("main"), cwd: "/c" },
        { line: log("dev"), cwd: "/p" },
      ],
    ]);
  });
  it("escapes the control characters of every field it prints, a tab included", () => {
    const fake = fakeIo(
      { [log("ma\tin")]: { stdout: "2026-12-01\tfix: one\n" } },
      { "/r/REGISTER.md": register("| A\t1 | x\u0007 | commit fix: one |"), "/r/ROSTER.md": roster("| alice | active |") },
    );
    expect([registersCommand(fake.io, "/r/docketkit", ["tsv", "r\tun", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "ma\tin"]), fake.out()]).toEqual([0, [HEADER, "r\\u0009un\tA\\u00091\tx\\u0007\tlanded\t2026-12-01\t/c\tma\\u0009in", ""].join("\n")]);
  });
  it("escapes a backslash too, so that every field reads back exactly, and cuts no field", () => {
    const long = `/c/${"d".repeat(198)}`;
    const fake = fakeIo({ [log("main")]: { stdout: "2026-12-01\tfix: one\n" } }, { "/r/REGISTER.md": register("| A1 | x\u2028y\u202ez | commit fix: one |"), "/r/ROSTER.md": roster() });
    expect([registersCommand(fake.io, "/r/docketkit", ["tsv", "a\\u0009b\\", "/r/REGISTER.md", "/r/ROSTER.md", long, "main"]), fake.out()]).toEqual([
      0,
      [HEADER, `a\\\\u0009b\\\\\tA1\tx\\u2028y\\u202ez\tlanded\t2026-12-01\t${long}\tmain`, ""].join("\n"),
    ]);
  });
  // A row whose commit landed but whose cells keep it open is open, not ambiguous, and an open
  // row is given no landing, though its subject landed.
  it("prints a landed commit its cells keep open as open, with no landing", () => {
    const text = ["| Id | Owner | Disposition | Note |", "|---|---|---|---|", "| A1 |  | commit fix: one | not landed |", ""].join("\n");
    const fake = fakeIo({ [log("main")]: { stdout: "2026-12-01\tfix: one\n" } }, { "/r/REGISTER.md": text, "/r/ROSTER.md": roster() });
    expect([registersCommand(fake.io, "/r/docketkit", ["tsv", "r", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]), fake.out(), fake.err()]).toEqual([0, `${HEADER}\nr\tA1\t\topen\t\t\t\n`, ""]);
  });
  it("prints each row open for an empty history", () => {
    const fake = fakeIo({}, { "/r/REGISTER.md": register("| A1 |  | open |"), "/r/ROSTER.md": roster() });
    expect([registersCommand(fake.io, "/r/docketkit", ["tsv", "r", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]), fake.out(), fake.err()]).toEqual([0, `${HEADER}\nr\tA1\t\topen\t\t\t\n`, ""]);
  });
  it("refuses a register without rows, and prints no table", () => {
    const fake = fakeIo({}, { "/r/REGISTER.md": register(), "/r/ROSTER.md": roster() });
    expect([registersCommand(fake.io, "/r/docketkit", ["tsv", "r", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]), fake.out(), fake.err()]).toEqual([
      1,
      "/r/REGISTER.md: line 1: a table with no row\n",
      "error: 1 problem(s) in /r/REGISTER.md, listed above\n",
    ]);
  });
  it.each(["2026-12-01 fix: one", "x2026-12-01\tfix: one", "20261-12-01\tfix: one", "2026-1-01\tfix: one", "2026-121-01\tfix: one", "2026-12-1\tfix: one", "2026-12-011\tfix: one", "2026-12-0a\tfix: one", "2026/12/01\tfix: one", ""])(
    "refuses a line of the history that is not a date, a tab and a subject: %j",
    (line) => {
      const fake = fakeIo({ [log("main")]: { stdout: `2026-12-01\tfix: one\n${line}\n` } }, FILES);
      expect([registersCommand(fake.io, "/r/docketkit", ["tsv", "r", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]), fake.out(), fake.err()]).toEqual([
        1,
        "",
        `error: cannot read the history of main in /c: line 2 is not a date, a tab and a subject: ${JSON.stringify(line).slice(1, -1).replaceAll("\\t", "\\u0009")}\n`,
      ]);
    },
  );
  it("reads the files and the history as status does", () => {
    const missing = fakeIo({}, { "/r/ROSTER.md": roster() });
    expect([registersCommand(missing.io, "/r/docketkit", ["tsv", "r", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]), missing.err(), missing.calls]).toEqual([1, "error: cannot read /r/REGISTER.md: no such file\n", []]);
    const silent = fakeIo({ [log("main")]: { status: 128 } }, FILES);
    expect([registersCommand(silent.io, "/r/docketkit", ["tsv", "r", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]), silent.out(), silent.err()]).toEqual([1, "", "error: cannot read the history of main in /c: git exited 128\n"]);
    const broken = fakeIo({ [log("main")]: { status: 128, stderr: "fatal: bad revision 'main'\n" } }, FILES);
    expect([registersCommand(broken.io, "/r/docketkit", ["tsv", "r", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]), broken.out(), broken.err()]).toEqual([1, "", "error: cannot read the history of main in /c: fatal: bad revision 'main'\n"]);
    const problem = fakeIo({}, { "/r/REGISTER.md": register("| A1 | open |"), "/r/ROSTER.md": roster() });
    expect([registersCommand(problem.io, "/r/docketkit", ["tsv", "r", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]), problem.out(), problem.calls]).toEqual([1, "/r/REGISTER.md: line 3: 2 cells, the header has 3\n", []]);
  });
  it.each([[["tsv"]], [["tsv", "r", "/r/REGISTER.md", "/r/ROSTER.md"]], [["tsv", "r", "/r/REGISTER.md", "/r/ROSTER.md", "/c"]], [["tsv", "r", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main", "/p"]]])("refuses %j as a usage error, and reads nothing", (args) => {
    const fake = fakeIo({});
    expect([registersCommand(fake.io, "/r/docketkit", args), fake.out(), fake.err(), fake.calls]).toEqual([
      2,
      "",
      "error: expected: status, check, tsv, normalise, rows, close, record, link, history or query, with its arguments (see: /r/docketkit --help)\n",
      [],
    ]);
  });
});

describe("tsvField", () => {
  // The package's one rule (`shown`): each edge of each escaped class, and the character on either side of it.
  it.each([
    ["\u0000\u001f\u0020", "\\u0000\\u001f "],
    ["\u007e\u007f\u009f\u00a0", "~\\u007f\\u009f\u00a0"],
    ["\u2027\u2028\u2029\u202a\u202e\u202f", "\u2027\\u2028\\u2029\\u202a\\u202e\u202f"],
    ["\u2065\u2066\u2069\u206a\u2070", "\u2065\\u2066\\u2069\\u206a\u2070"],
    ["\u061b\u061c\u200a\u200b\u200d\u200e\u200f\u2010", "\u061b\\u061c\u200a\\u200b\\u200d\\u200e\\u200f\u2010"],
    ["\u00ad\ufeff\u{e0001}\ud800", "\\u00ad\\ufeff\\udb40\\udc01\\ud800"],
    ["\\\\u0041", "\\\\\\\\u0041"],
    ["plain _text_ é", "plain _text_ é"],
  ])("writes %j as %j", (text, field) => {
    expect(tsvField(text)).toBe(field);
  });
});
