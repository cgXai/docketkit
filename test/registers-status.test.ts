import { describe, expect, it } from "vitest";
import { registersCommand } from "../src/registers/command.ts";
import { statusOf, straysOf, written } from "../src/registers/status.ts";
import { readRegister, type Row } from "../src/registers/read.ts";
import { boardJson, fakeIo, showBoard } from "./fake.ts";

/** A row of a register, its line 1. */
function row(id: string, disposition: Row["disposition"], owner?: string): Row {
  return { id, line: 1, owner, disposition, commits: [], after: [], beside: [] };
}

/** A roster of these owners and states. */
const ROSTER = new Map([
  ["alice", "active"],
  ["bob", "closed"],
] as const);

describe("straysOf", () => {
  // Only a commit row is read; a hash git does not resolve is context; the first stray is named.
  it("names the first commit of a commit row's cells whose subject is on none of the refs", () => {
    const rows = readRegister(
      [
        "| Id | Disposition | Commit or reason | Owner |",
        "|---|---|---|---|",
        "| A1 | commit fix: one | 1111111a, 2222222b, 3333333c | x |",
        "| A2 | commit fix: one | 1111111a, see 4444444d | x |",
        "| A3 | rejected: held | 2222222b | x |",
        "| A4 | commit fix: one | none | x |",
        "| A5 | commit fix: one | abcdefab | x |",
        "| A6 | commit fix: one | 12345678 | x |",
        "| A7 | commit fix: one | 20240101, defaced, 1111111A | x |",
        "| A8 | commit fix: one | 1111111a, ABCDEF12 | x |",
        "| A9 | commit fix: one | grown at 2b2b2b2b2; absent from main at 1a1a1a1a1, absent from  9f9f9f9; Absent From 8e8e8e8 | x |",
        "| A10 | commit fix: one | that 7a7a7a7, beat 6b6b6b6 | x |",
        "| A11 | commit fix: one | absent from main, see 5c5c5c5 | x |",
        "",
      ].join("\n"),
    ).rows;
    // A hash of letters alone, or of digits alone, is one when it resolves, and context when it
    // does not; one mixing both that no checkout resolves names a commit not fetched.
    const subjects = new Map([["1111111a", "fix: one"], ["1111111A", "fix: one"], ["2222222b", "test: two"], ["3333333c", "test: three"], ["abcdefab", "test: letters"], ["12345678", "test: digits"]]);
    const strays = straysOf(rows, (hash) => subjects.get(hash), new Set(["fix: one"]));
    expect([...strays].map(([stray, why]) => [stray.id, why])).toEqual([
      ["A1", { hash: "2222222b", resolved: true }],
      ["A2", { hash: "4444444d", resolved: false }],
      ["A5", { hash: "abcdefab", resolved: true }],
      ["A6", { hash: "12345678", resolved: true }],
      ["A8", { hash: "ABCDEF12", resolved: false }],
      ["A10", { hash: "7a7a7a7", resolved: false }],
      ["A11", { hash: "5c5c5c5", resolved: false }],
    ]);
    expect([...straysOf(rows, (hash) => subjects.get(hash), new Set(["fix: one", "test: two", "test: three", "test: letters", "test: digits"]))].map(([stray]) => stray.id)).toEqual(["A2", "A8", "A10", "A11"]);
  });
});

describe("statusOf", () => {
  it("tells each row landed, open, filed or rejected, and the open ones without an active owner", () => {
    const rows = [
      row("A1", { kind: "commit", subject: "fix: one" }, "bob"),
      row("A2", { kind: "commit", subject: "fix: never made" }, "alice"),
      row("A3", { kind: "open" }, "alice"),
      row("A4", { kind: "waits", what: "a choice" }, "bob"),
      row("A5", { kind: "unread", text: "" }),
      row("A6", { kind: "open" }, "stranger"),
      row("A7", { kind: "step", card: 7, step: 47, quote: "a" }),
      row("A8", { kind: "rejected", reason: "held" }),
    ];
    expect(statusOf(rows, ROSTER, new Set(["fix: one", "fix: other"]), [new Map([[7, [...Array.from({ length: 46 }, () => "b"), "a"]]])], new Set(["fix: never made"]), new Map())).toEqual({
      landed: [rows[0]],
      open: [rows[1], rows[2], rows[3], rows[4], rows[5]],
      ambiguous: [rows[1]],
      orphaned: [rows[3], rows[4], rows[5]],
      filed: [rows[6]],
      rejected: [rows[7]],
      cautioned: new Map(),
    });
  });
  it("finds a subject only whole: a prefix or a longer subject is not it", () => {
    const rows = [row("A1", { kind: "commit", subject: "fix: one" })];
    expect(statusOf(rows, ROSTER, new Set(["fix: one two", "fix: on"]), [], new Set(), new Map()).landed).toEqual([]);
  });
});

/** A register of these rows, under an `Id | Owner | Disposition` header. */
function register(...rows: readonly string[]): string {
  return ["| Id | Owner | Disposition |", "|---|---|---|", ...rows, ""].join("\n");
}

/** A roster of these rows. */
function roster(...rows: readonly string[]): string {
  return ["| Owner | State |", "|---|---|", ...rows, ""].join("\n");
}

/** The history the command reads, as the fake answers it. */
const LOG = "git log --reverse --format=%cs%x09%s --end-of-options main";
/** The board's path. */
const BOARD = "plan/board.json";
/** The command that shows it at main. */
const SHOW = showBoard("main", BOARD);

describe("registersCommand status", () => {
  it("prints each row by what became of it, and the open ones without an active owner", () => {
    const fake = fakeIo(
      { [LOG]: { stdout: "2026-12-01\tfix: one\n2026-12-02\tchore: other\n" }, [SHOW]: { stdout: boardJson({ 7: 47 }) } },
      {
        "/r/REGISTER.md": register("| A1 | alice | commit fix: one |", "| A2 | bob | open |", "| A3 |  | waits: a choice |", "| A4 | alice | **applied** |", '| A5 |  | step #7 47 "step 47" |', "| A6 |  | rejected: held |"),
        "/r/ROSTER.md": roster("| alice | active |", "| bob | closed |"),
      },
    );
    expect([registersCommand(fake.io, "/r/docketkit", ["status", "--board", "/b", "main", BOARD, "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]), fake.out(), fake.err(), fake.calls]).toEqual([
      0,
      [
        "landed 1, open 3, no active owner 2, filed 1, rejected 1",
        "landed A1 alice commit fix: one",
        "open A2 bob open",
        "open A3 (no owner) waits: a choice",
        "open A4 alice **applied**",
        "no active owner A2 bob (closed)",
        "no active owner A3 (no owner)",
        'filed A5 (no owner) step #7 47 "step 47"',
        "rejected A6 (no owner) rejected: held",
        "",
      ].join("\n"),
      "",
      [
        { line: SHOW, cwd: "/b" },
        { line: LOG, cwd: "/c" },
      ],
    ]);
  });
  // A step is filed only where a board named holds it: none named, a card short of it, a card
  // missing; and filed when any board named holds it.
  it.each([
    [[], 'open A1 (no owner) step #7 47 "step 47" (no board named)'],
    [["--board", "/b", "main", BOARD], 'open A1 (no owner) step #7 47 "step 47" (not on the boards named)'],
    [["--board", "/b", "dev", BOARD], 'open A1 (no owner) step #7 47 "step 47" (not on the boards named)'],
    [["--board", "/b", "main", BOARD, "--board", "/p", "release", "board.json"], 'filed A1 (no owner) step #7 47 "step 47"'],
  ])("files a step row only where a board holds it: %j", (options, line) => {
    const fake = fakeIo(
      { [showBoard("main", BOARD)]: { stdout: boardJson({ 7: 46 }) }, [showBoard("dev", BOARD)]: { stdout: boardJson({ 6: 47 }) }, [showBoard("release", "board.json")]: { stdout: boardJson({ 7: 47 }) } },
      { "/r/REGISTER.md": register('| A1 |  | step #7 47 "step 47" |'), "/r/ROSTER.md": roster() },
    );
    expect([registersCommand(fake.io, "/r/docketkit", ["status", ...options, "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]), fake.out().split("\n")[1], fake.err()]).toEqual([0, line, ""]);
  });
  // A subject found only before `--since` is ambiguous (an older fix of the same words), not
  // landed; one found on or after it lands, at its first commit on or after it; the day itself counts.
  it("lands a subject only from --since on, and says one found only before it", () => {
    const fake = fakeIo(
      { [LOG]: { stdout: "2026-11-30\tfix: old\n2026-11-30\tfix: both\n2026-12-01\tfix: day\n2026-12-02\tfix: both\n" } },
      { "/r/REGISTER.md": register("| A1 |  | commit fix: old |", "| A2 |  | commit fix: both |", "| A3 |  | commit fix: day |", "| A4 |  | commit fix: never |"), "/r/ROSTER.md": roster() },
    );
    expect([registersCommand(fake.io, "/r/docketkit", ["status", "--since", "2026-12-01", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]), fake.out(), fake.err()]).toEqual([
      0,
      [
        "landed 2, open 2, no active owner 2, filed 0, rejected 0",
        "landed A2 (no owner) commit fix: both",
        "landed A3 (no owner) commit fix: day",
        "open A1 (no owner) commit fix: old (found on main only before 2026-12-01)",
        "open A4 (no owner) commit fix: never (not found on main)",
        "no active owner A1 (no owner)",
        "no active owner A4 (no owner)",
        "",
      ].join("\n"),
      "",
    ]);
  });
  // A day of the calendar at its edges: a leap day, and a year below 100, which `Date.UTC` would move to the 1900s.
  it.each(["2024-02-29", "0050-01-01", "2026-12-31"])("takes %s as a day for --since", (day) => {
    const fake = fakeIo({}, { "/r/REGISTER.md": register("| A1 |  | open |"), "/r/ROSTER.md": roster() });
    expect([registersCommand(fake.io, "/r/docketkit", ["status", "--since", day, "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]), fake.err()]).toEqual([0, ""]);
  });
  it("lists a row in its form whose cells say it has not landed among the open, with why", () => {
    const fake = fakeIo({ [LOG]: { stdout: "2026-12-01\tfix: one\n" } }, { "/r/REGISTER.md": ["| Id | Owner | Disposition | Note |", "|---|---|---|---|", "| A1 |  | commit fix: one | not landed |", ""].join("\n"), "/r/ROSTER.md": roster() });
    expect([registersCommand(fake.io, "/r/docketkit", ["status", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]), fake.out().split("\n").slice(0, 2)]).toEqual([0, ["landed 0, open 1, no active owner 1, filed 0, rejected 0", "open A1 (no owner) commit fix: one (its cells say not landed)"]]);
  });
  // A step is the one its row names only when the board's title opens with the words the row
  // quotes, 3 words at least or the whole title, its spaces normalised: in its form, which
  // then alone decides, else at the start of a cell beside it, every such cell agreeing; a card
  // long enough is not enough.
  it.each([
    ['| A1 |  | step #7 2 "b c d" |  |  |', 'filed A1 (no owner) step #7 2 "b c d"'],
    ['| A1 |  | step #7 2 "b c d e" |  |  |', 'filed A1 (no owner) step #7 2 "b c d e"'],
    ['| A1 |  | step #7 1 "a" |  |  |', 'filed A1 (no owner) step #7 1 "a"'],
    ['| A1 |  | step #7 2 "b c" |  |  |', 'open A1 (no owner) step #7 2 "b c" (the words quoted are too few: 3 at least, or the whole title)'],
    ['| A1 |  | step #7 2 "b" |  |  |', 'open A1 (no owner) step #7 2 "b" (the words quoted are too few: 3 at least, or the whole title)'],
    ['| A1 |  | step #7 2 | “b  c  d” |  |', "filed A1 (no owner) step #7 2"],
    ['| A1 |  | step #7 2 | "b c d", its title |  |', "filed A1 (no owner) step #7 2"],
    ['| A1 |  | step #7 2 |   "  b c d " |  |', "filed A1 (no owner) step #7 2"],
    ['| A1 |  | step #7 2 | quotes "b c d" |  |', "open A1 (no owner) step #7 2 (no words of the step quoted)"],
    ['| A1 |  | step #7 2 | quotes "b" |  |', "open A1 (no owner) step #7 2 (no words of the step quoted)"],
    ['| A1 |  | step #7 2 |  |  |', "open A1 (no owner) step #7 2 (no words of the step quoted)"],
    ['| A1 |  | step #7 2 "the cache\'s peak size" |  |  |', `open A1 (no owner) step #7 2 "the cache's peak size" (the words quoted are not step #7 2's)`],
    ['| A1 |  | step #7 2 "c" |  |  |', `open A1 (no owner) step #7 2 "c" (the words quoted are not step #7 2's)`],
    ['| A1 |  | step #7 4 "b c d" |  |  |', 'open A1 (no owner) step #7 4 "b c d" (not on the boards named)'],
    ['| A1 |  | step #25 1 "b c d" |  |  |', 'open A1 (no owner) step #25 1 "b c d" (not on the boards named)'],
    ['| A1 |  | step #7 2 "bc d e" |  |  |', `open A1 (no owner) step #7 2 "bc d e" (the words quoted are not step #7 2's)`],
    ['| A1 |  | step #7 2 | " " |  |', "open A1 (no owner) step #7 2 (no words of the step quoted)"],
    ['| A1 |  | step #7 2 | "b |  |', "open A1 (no owner) step #7 2 (no words of the step quoted)"],
    // The form's quote decides alone, whatever a cell quotes; cells that open with a quote agree.
    ['| A1 |  | step #7 2 "c d e" | "b c d" |  |', `open A1 (no owner) step #7 2 "c d e" (the words quoted are not step #7 2's)`],
    ['| A1 |  | step #7 2 | "z y x", then "b c d" |  |', "open A1 (no owner) step #7 2 (the words quoted are not step #7 2's)"],
    ['| A1 |  | step #7 2 | "b c d" | "x y z" |', "open A1 (no owner) step #7 2 (the words quoted are not step #7 2's)"],
    ['| A1 |  | step #7 2 | "b c d" | "b c d e" |', "filed A1 (no owner) step #7 2"],
    ['| A1 |  | step #7 2 | "b c d" | "b c" |', "open A1 (no owner) step #7 2 (the words quoted are too few: 3 at least, or the whole title)"],
    ['| A1 |  | step #7 2 | x"b c d" |  |', "open A1 (no owner) step #7 2 (no words of the step quoted)"],
  ])("files %s only as the step its words quote", (line, said) => {
    const fake = fakeIo(
      { [SHOW]: { stdout: boardJson({ 7: ["a", "b   c d e", "c"] }) } },
      { "/r/REGISTER.md": ["| Id | Owner | Disposition | Note | More |", "|---|---|---|---|---|", line, ""].join("\n"), "/r/ROSTER.md": roster() },
    );
    expect([registersCommand(fake.io, "/r/docketkit", ["status", "--board", "/b", "main", BOARD, "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]), fake.out().split("\n")[1], fake.err()]).toEqual([0, said, ""]);
  });
  // A card's steps often share their first words: the words quoted name one step of the card
  // only when no other of its titles opens with them, so that a renumbering cannot move them.
  it.each([
    ['| A1 |  | step #7 1 "b c d" |  |  |', 'open A1 (no owner) step #7 1 "b c d" (the words quoted open steps 1 and 2 of card #7: quote more)'],
    ['| A1 |  | step #7 2 | "b c d" |  |', "open A1 (no owner) step #7 2 (the words quoted open steps 2 and 1 of card #7: quote more)"],
    ['| A1 |  | step #7 1 "b c d e" |  |  |', 'filed A1 (no owner) step #7 1 "b c d e"'],
    ['| A1 |  | step #7 3 "x" |  |  |', 'filed A1 (no owner) step #7 3 "x"'],
    // Every quote of the row must name its step alone: a longer one agreeing does not save a shorter one.
    ['| A1 |  | step #7 1 | "b c d" | "b c d e" |', "open A1 (no owner) step #7 1 (the words quoted open steps 1 and 2 of card #7: quote more)"],
  ])("files %s only by words no other step of its card opens with", (line, said) => {
    const fake = fakeIo(
      { [SHOW]: { stdout: boardJson({ 7: ["b c d e", "b c d f", "x"] }) } },
      { "/r/REGISTER.md": ["| Id | Owner | Disposition | Note | More |", "|---|---|---|---|---|", line, ""].join("\n"), "/r/ROSTER.md": roster() },
    );
    expect([registersCommand(fake.io, "/r/docketkit", ["status", "--board", "/b", "main", BOARD, "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]), fake.out().split("\n")[1], fake.err()]).toEqual([0, said, ""]);
  });
  // Prose left of the disposition quotes other texts: only the cells right of it (and a commit column) file a step.
  it("files no step by a quote left of the disposition", () => {
    const fake = fakeIo(
      { [SHOW]: { stdout: boardJson({ 7: ["b c d e"] }) } },
      { "/r/REGISTER.md": ["| Id | Note | Disposition | More |", "|---|---|---|---|", '| A1 | "b c d" | step #7 1 |  |', '| A2 |  | step #7 1 | "b c d" |', ""].join("\n"), "/r/ROSTER.md": roster() },
    );
    expect([registersCommand(fake.io, "/r/docketkit", ["status", "--board", "/b", "main", BOARD, "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]), fake.out().split("\n").filter((line) => line.includes("step #7 1"))]).toEqual([
      0,
      ["open A1 (no owner) step #7 1 (no words of the step quoted)", "filed A2 (no owner) step #7 1"],
    ]);
  });
  it("reads the other steps of the card on every board named, a board without the card holding none", () => {
    const fake = fakeIo(
      { [SHOW]: { stdout: boardJson({ 7: ["b c d e", "x"] }) }, [showBoard("release", "board.json")]: { stdout: boardJson({ 6: ["b c d f"] }) }, [showBoard("dev", "board.json")]: { stdout: boardJson({ 7: ["y", "b c d g"] }) } },
      { "/r/REGISTER.md": ["| Id | Owner | Disposition |", "|---|---|---|", '| A1 |  | step #7 1 "b c d" |', ""].join("\n"), "/r/ROSTER.md": roster() },
    );
    const run = (boards: readonly string[]): readonly [number, string | undefined] => [registersCommand(fake.io, "/r/docketkit", ["status", "--board", "/b", "main", BOARD, ...boards, "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]), fake.out().split("\n").findLast((line) => line.includes("step #7 1"))];
    expect([run(["--board", "/p", "release", "board.json"]), run(["--board", "/p", "release", "board.json", "--board", "/p", "dev", "board.json"])]).toEqual([
      [0, 'filed A1 (no owner) step #7 1 "b c d"'],
      [0, 'open A1 (no owner) step #7 1 "b c d" (the words quoted open steps 1 and 2 of card #7: quote more)'],
    ]);
  });
  it("files a step that one board named holds with the words quoted, whatever another holds there", () => {
    const fake = fakeIo(
      { [SHOW]: { stdout: boardJson({ 7: ["a", "x"] }) }, "git show --end-of-options release:board.json": { stdout: boardJson({ 7: ["a", "b c d"] }) } },
      { "/r/REGISTER.md": register('| A1 |  | step #7 2 "b c d" |'), "/r/ROSTER.md": roster() },
    );
    expect([registersCommand(fake.io, "/r/docketkit", ["status", "--board", "/b", "main", BOARD, "--board", "/p", "release", "board.json", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]), fake.out().split("\n")[1]]).toEqual([0, 'filed A1 (no owner) step #7 2 "b c d"']);
  });
  it("refuses a board git cannot show, or one it cannot read, naming it", () => {
    const files = { "/r/REGISTER.md": register("| A1 |  | open |"), "/r/ROSTER.md": roster() };
    const args = ["status", "--board", "/b", "main", BOARD, "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"];
    const unshown = fakeIo({ [SHOW]: { status: 128, stderr: "fatal: invalid object name 'main'.\n" } }, files);
    expect([registersCommand(unshown.io, "/r/docketkit", args), unshown.out(), unshown.err(), unshown.lines()]).toEqual([1, "", `error: cannot read the board main:${BOARD} in /b: fatal: invalid object name 'main'.\n`, [SHOW]]);
    const silent = fakeIo({ [SHOW]: { status: 128 } }, files);
    expect([registersCommand(silent.io, "/r/docketkit", args), silent.err()]).toEqual([1, `error: cannot read the board main:${BOARD} in /b: git exited 128\n`]);
    const odd = fakeIo({ [SHOW]: { stdout: "{}" } }, files);
    expect([registersCommand(odd.io, "/r/docketkit", args), odd.out(), odd.err(), odd.lines()]).toEqual([1, "", `error: the board main:${BOARD} in /b is not one this command reads\n`, [SHOW]]);
    const control = fakeIo({ [showBoard("m\u001b", "b\n")]: { stdout: "{}" } }, files);
    expect([registersCommand(control.io, "/r/docketkit", ["status", "--board", "/b", "m\u001b", "b\n", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]), control.err()]).toEqual([1, "error: the board m\\u001b:b\\u000a in /b is not one this command reads\n"]);
  });
  it("says an owner the roster does not name, and a commit not found, as such", () => {
    const fake = fakeIo(
      {},
      {
        "/r/REGISTER.md": register("| A1 | ghost | commit fix: never |"),
        "/r/ROSTER.md": roster("| alice | active |"),
      },
    );
    expect([registersCommand(fake.io, "/r/docketkit", ["status", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]), fake.out()]).toEqual([
      0,
      ["landed 0, open 1, no active owner 1, filed 0, rejected 0", "open A1 ghost commit fix: never (not found on main)", "no active owner A1 ghost (not on the roster)", ""].join("\n"),
    ]);
  });
  it("reads a commit landed when any history named holds it, and names them all", () => {
    const fake = fakeIo(
      { [LOG]: { stdout: "2026-12-01\tfix: one\n" }, "git log --reverse --format=%cs%x09%s --end-of-options feature/x": { stdout: "2026-12-01\tfix: two\n" } },
      {
        "/r/REGISTER.md": register("| A1 | alice | commit fix: one |", "| A2 | alice | commit fix: two |", "| A3 | alice | commit fix: three |"),
        "/r/ROSTER.md": roster("| alice | active |"),
      },
    );
    expect([registersCommand(fake.io, "/r/docketkit", ["status", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main", "/p", "feature/x"]), fake.out(), fake.calls.map((call) => [call.line, call.cwd])]).toEqual([
      0,
      [
        "landed 2, open 1, no active owner 0, filed 0, rejected 0",
        "landed A1 alice commit fix: one",
        "landed A2 alice commit fix: two",
        "open A3 alice commit fix: three (not found on main, feature/x)",
        "",
      ].join("\n"),
      [
        [LOG, "/c"],
        ["git log --reverse --format=%cs%x09%s --end-of-options feature/x", "/p"],
      ],
    ]);
  });
  it("names the second history it cannot read", () => {
    const fake = fakeIo({ "git log --reverse --format=%cs%x09%s --end-of-options gone": { status: 128, stderr: "fatal: gone\n" } }, { "/r/REGISTER.md": register("| A1 |  | open |"), "/r/ROSTER.md": roster("| a | active |") });
    expect([registersCommand(fake.io, "/r/docketkit", ["status", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main", "/p", "gone"]), fake.out(), fake.err()]).toEqual([1, "", "error: cannot read the history of gone in /p: fatal: gone\n"]);
  });
  it("escapes what it prints of a register", () => {
    const fake = fakeIo({}, { "/r/REGISTER.md": register("| A\u001b1 | x\u0007 | open\u0085 |"), "/r/ROSTER.md": roster("| alice | active |") });
    expect([registersCommand(fake.io, "/r/docketkit", ["status", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]), fake.out()]).toEqual([
      0,
      ["landed 0, open 1, no active owner 1, filed 0, rejected 0", "open A\\u001b1 x\\u0007 open\\u0085", "no active owner A\\u001b1 x\\u0007 (not on the roster)", ""].join("\n"),
    ]);
  });
  it.each([
    [[], "expected: status, check, tsv, normalise, rows, close, record, link, history or query, with its arguments (see: /r/docketkit --help)"],
    [["status"], "expected: status, check, tsv, normalise, rows, close, record, link, history or query, with its arguments (see: /r/docketkit --help)"],
    [["status", "a", "b", "c"], "expected: status, check, tsv, normalise, rows, close, record, link, history or query, with its arguments (see: /r/docketkit --help)"],
    [["status", "a", "b", "c", "d", "e"], "expected: status, check, tsv, normalise, rows, close, record, link, history or query, with its arguments (see: /r/docketkit --help)"],
    [["status", "--board", "/b", "main"], "--board takes a checkout, a ref and a path (see: /r/docketkit --help)"],
    [["status", "--board", "/b"], "--board takes a checkout, a ref and a path (see: /r/docketkit --help)"],
    [["status", "--board"], "--board takes a checkout, a ref and a path (see: /r/docketkit --help)"],
    [["status", "--board", "/b", "main", BOARD], "expected: status, check, tsv, normalise, rows, close, record, link, history or query, with its arguments (see: /r/docketkit --help)"],
    [["status", "--other", "/b", "main", "p", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"], "unknown option --other (see: /r/docketkit --help)"],
    [["status", "--since"], "--since takes a day YYYY-MM-DD (see: /r/docketkit --help)"],
    [["normalise", "--board", "/b", "main", BOARD, "/r/REGISTER.md", "/c"], "expected: status, check, tsv, normalise, rows, close, record, link, history or query, with its arguments (see: /r/docketkit --help)"],
    [["status", "--board", "b", "main", BOARD, "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"], "b is not an absolute path (see: /r/docketkit --help)"],
    [["status", "--closed", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"], "expected: status, check, tsv, normalise, rows, close, record, link, history or query, with its arguments (see: /r/docketkit --help)"],
    [["tsv", "--closed", "r", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"], "expected: status, check, tsv, normalise, rows, close, record, link, history or query, with its arguments (see: /r/docketkit --help)"],
    [["check", "--closed", "--closed", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"], "--closed given twice (see: /r/docketkit --help)"],
    [["status", "--since", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"], "expected: status, check, tsv, normalise, rows, close, record, link, history or query, with its arguments (see: /r/docketkit --help)"],
    [["status", "--since", "2026-12-01", "--since", "2026-12-02", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"], "--since given twice (see: /r/docketkit --help)"],
    [["status", "--since", "x2026-12-01", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"], "--since x2026-12-01 is not a date YYYY-MM-DD (see: /r/docketkit --help)"],
    [["status", "--since", "2026-12-01x", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"], "--since 2026-12-01x is not a date YYYY-MM-DD (see: /r/docketkit --help)"],
    [["status", "--since", "2026-02-30", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"], "--since 2026-02-30 is not a date YYYY-MM-DD (see: /r/docketkit --help)"],
    [["status", "--since", "2026-02-29", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"], "--since 2026-02-29 is not a date YYYY-MM-DD (see: /r/docketkit --help)"],
    [["status", "--since", "2026-12-00", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"], "--since 2026-12-00 is not a date YYYY-MM-DD (see: /r/docketkit --help)"],
    [["status", "--since", "2026-12-1", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"], "--since 2026-12-1 is not a date YYYY-MM-DD (see: /r/docketkit --help)"],
    [["status", "--since", "2026-13-01", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"], "--since 2026-13-01 is not a date YYYY-MM-DD (see: /r/docketkit --help)"],
    [["status", "--since", "x\u001b", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"], "--since x\\u001b is not a date YYYY-MM-DD (see: /r/docketkit --help)"],
    [["--help", "x"], "expected: status, check, tsv, normalise, rows, close, record, link, history or query, with its arguments (see: /r/docketkit --help)"],
    [["other", "a", "b", "c", "d"], "expected: status, check, tsv, normalise, rows, close, record, link, history or query, with its arguments (see: /r/docketkit --help)"],
    [["status", "REGISTER.md", "/r/ROSTER.md", "/c", "main"], "REGISTER.md is not an absolute path (see: /r/docketkit --help)"],
    [["status", "/r/REGISTER.md", "ROSTER.md", "/c", "main"], "ROSTER.md is not an absolute path (see: /r/docketkit --help)"],
    [["status", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main", "c", "dev"], "c is not an absolute path (see: /r/docketkit --help)"],
    [["status", "/r/a\nb.md", "/r/ROSTER.md", "/c", "main"], "/r/a\\u000ab.md holds a control, format or separator character (see: /r/docketkit --help)"],
    [["status", "/r/a\u200bb.md", "/r/ROSTER.md", "/c", "main"], "/r/a\\u200bb.md holds a control, format or separator character (see: /r/docketkit --help)"],
    [["tsv", "r", "REGISTER.md", "/r/ROSTER.md", "/c", "main"], "REGISTER.md is not an absolute path (see: /r/docketkit --help)"],
    [["normalise", "/r/REGISTER.md", "c"], "c is not an absolute path (see: /r/docketkit --help)"],
  ])("refuses %j as a usage error", (args, reason) => {
    const fake = fakeIo({});
    expect([registersCommand(fake.io, "/r/docketkit", args), fake.out(), fake.err(), fake.calls]).toEqual([2, "", `error: ${reason}\n`, []]);
  });
  it("prints its usage on stdout for --help, and reads nothing", () => {
    const fake = fakeIo({});
    expect([registersCommand(fake.io, "/r/docketkit", ["--help"]), fake.out(), fake.err(), fake.calls]).toEqual([
      0,
      [
        "usage: /r/docketkit status [--board <checkout> <ref> <path>]... [--since <YYYY-MM-DD>] [--rows | --store <dir>] <register> <roster> <checkout> <ref> [<checkout> <ref>]...",
        "       /r/docketkit check [--board <checkout> <ref> <path>]... [--since <YYYY-MM-DD>] [--closed] [--rows | --store <dir>] <register> <roster> <checkout> <ref> [<checkout> <ref>]...",
        "       /r/docketkit tsv [--board <checkout> <ref> <path>]... [--since <YYYY-MM-DD>] [--rows | --store <dir>] <run> <register> <roster> <checkout> <ref> [<checkout> <ref>]...",
        "       /r/docketkit normalise <register> <checkout>",
        "       /r/docketkit rows <register>",
        "       /r/docketkit close --store <dir> --at <YYYY-MM-DDTHH:MM:SSZ> [--board <checkout> <ref> <path>]... [--since <YYYY-MM-DD>] <review> <roster> <checkout> <ref> [<checkout> <ref>]...",
        "       /r/docketkit record --store <dir> --at <YYYY-MM-DDTHH:MM:SSZ> [--rows] [--accept-absent] <area> <review> <register>",
        "       /r/docketkit link --store <dir> --at <YYYY-MM-DDTHH:MM:SSZ> <finding> <finding of an earlier review>",
        "       /r/docketkit history --store <dir> <finding>",
        "       /r/docketkit query --store <dir> [--area <area>] [--review <review>] [--state <state>] [--owner <owner>]",
        "       /r/docketkit export --store <dir> --format <jsonl|json|tsv|csv|markdown|txt> [--area <area>] [--review <review>] [--state <state>] [--owner <owner>]",
        "  every path is absolute, a board's apart, which is its path in its ref; a step is filed only where a board holds it",
        "  check --closed also refuses every open or waiting finding, whatever its owner",
        "  rows prints a register's findings as canonical rows; --rows reads the register named as such a file",
        "  --store <dir>: the register named is a review of that store, its findings as last recorded; close closes it once check --closed passes on it",
        "  record, link and close write the store you name, and nothing else; every other command writes nothing",
        "  --since: a commit committed before that day lands nothing; a subject found only before it is ambiguous; without it, a commit of any day lands its subject, so a check after a review gives the review's date",
        "  README.md says what each prints",
        "",
      ].join("\n"),
      "",
      [],
    ]);
  });
  it("names the tool by the command it was run as, shell-quoted, in its hints", () => {
    const fake = fakeIo({});
    expect([registersCommand(fake.io, "/my tools/docketkit", []), fake.err()]).toEqual([2, "error: expected: status, check, tsv, normalise, rows, close, record, link, history or query, with its arguments (see: '/my tools/docketkit' --help)\n"]);
  });
  it("names a file it cannot read", () => {
    const fake = fakeIo({}, { "/r/ROSTER.md": roster("| a | active |") });
    expect([registersCommand(fake.io, "/r/docketkit", ["status", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]), fake.err(), fake.calls]).toEqual([1, "error: cannot read /r/REGISTER.md: no such file\n", []]);
    const other = fakeIo({}, { "/r/REGISTER.md": register("| A1 |  | open |") });
    expect([registersCommand(other.io, "/r/docketkit", ["status", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]), other.err(), other.calls]).toEqual([1, "error: cannot read /r/ROSTER.md: no such file\n", []]);
  });
  it("prints every problem of the register and the roster, and reads no history", () => {
    const fake = fakeIo(
      {},
      {
        "/r/REGISTER.md": register("| A1 |  | open |", "| A2 |  | open |", "| A1 |  | open |"),
        "/r/ROSTER.md": roster("| a | paused |"),
      },
    );
    expect([registersCommand(fake.io, "/r/docketkit", ["status", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]), fake.out(), fake.err(), fake.calls]).toEqual([
      1,
      "/r/REGISTER.md: line 5: A1 already on line 3, apart from its rows\n/r/ROSTER.md: line 3: a's state is paused, not active or closed\n",
      "error: 2 problem(s) in /r/REGISTER.md and /r/ROSTER.md, listed above\n",
      [],
    ]);
  });
  it("names the one file that holds problems in its summary", () => {
    const fake = fakeIo({}, { "/r/REGISTER.md": register("| A1 |  | open |"), "/r/ROSTER.md": roster("| a | paused |", "| b | gone |") });
    expect([registersCommand(fake.io, "/r/docketkit", ["status", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]), fake.err()]).toEqual([1, "error: 2 problem(s) in /r/ROSTER.md, listed above\n"]);
  });
  it("names the history it cannot read, with git's first line", () => {
    const fake = fakeIo({ [LOG]: { status: 128, stderr: "fatal: bad revision 'main'\nmore\n" } }, { "/r/REGISTER.md": register("| A1 |  | open |"), "/r/ROSTER.md": roster("| a | active |") });
    expect([registersCommand(fake.io, "/r/docketkit", ["status", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]), fake.out(), fake.err()]).toEqual([1, "", "error: cannot read the history of main in /c: fatal: bad revision 'main'\n"]);
  });
});

describe("written", () => {
  it("writes an empty cell as (empty), so that it shows, and any other text as written", () => {
    expect([written({ kind: "unread", text: "" }), written({ kind: "unread", text: "x" })]).toEqual(["(empty)", "x"]);
  });
});
