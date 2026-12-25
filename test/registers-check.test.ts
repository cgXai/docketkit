import { describe, expect, it } from "vitest";
import { registersCommand } from "../src/registers/command.ts";
import { boardJson, fakeIo, showBoard } from "./fake.ts";

/** A register of these rows, under an `Id | Owner | Disposition` header. */
function register(...rows: readonly string[]): string {
  return ["| Id | Owner | Disposition |", "|---|---|---|", ...rows, ""].join("\n");
}

/** A roster with one active and one closed owner. */
const ROSTER = ["| Owner | State |", "|---|---|", "| alice | active |", "| bob | closed |", ""].join("\n");

/** The history the command reads, as the fake answers it. */
const LOG = "git log --reverse --format=%cs%x09%s --end-of-options main";

/** The check's arguments for the fake files. */
const ARGS = ["check", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"];
/** The command that shows the board. */
const SHOW = showBoard("main", "board.json");
/** Check's arguments with that board named. */
const BOARDED = ["check", "--board", "/b", "main", "board.json", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"];

/** The command that resolves `hash` to its subject in the checkout. */
function shown(hash: string): string {
  return `git show -s --format=%s --end-of-options ${hash}^{commit}`;
}

describe("registersCommand check", () => {
  // A table read for nothing is said, whatever the check finds, and changes no exit code.
  it("names each table it skipped before its verdict, passing or failing alike", () => {
    const text = ["| Group | State |", "|---|---|", "| G01 | landed |", "", "| Id | Owner | Disposition |", "|---|---|---|", "| A1 | alice | commit fix: one |", "", "| Tally | Rows |", "|---|---|", "| major | 2 |", ""].join("\n");
    const said = "skipped: line 1, a table with no Id and no Disposition column and no state not settled\nskipped: line 9, a table with no Id and no Disposition column and no state not settled\n";
    const landed = fakeIo({ [LOG]: { stdout: "2026-12-01\tfix: one\n" } }, { "/r/REGISTER.md": text, "/r/ROSTER.md": ROSTER });
    expect([registersCommand(landed.io, "/r/docketkit", ARGS), landed.out(), landed.err()]).toEqual([0, `${said}check: 1 finding(s), each in its form, landed, filed, rejected or with an active owner\n`, ""]);
    const missing = fakeIo({}, { "/r/REGISTER.md": text, "/r/ROSTER.md": ROSTER });
    expect([registersCommand(missing.io, "/r/docketkit", ARGS), missing.out(), missing.err()]).toEqual([1, `${said}line 7 A1: commit fix: one: not found on main\n`, "error: 1 finding(s) not settled in /r/REGISTER.md, listed above\n"]);
  });
  // A fix in two commits whose row names the first as its disposition and the second beside it:
  // landed only when every commit its cells name that git resolves is on the refs.
  it("refuses a landed row whose cells name a commit not on the refs, and passes it once both are", () => {
    const text = ["| Id | Disposition | Commit or reason | Owner |", "|---|---|---|---|", "| A1 | commit fix(x): one | 3c3c3c3c3, see bbbbbbbb, 0abc123de (A2, A3) | alice |", ""].join("\n");
    const files = { "/r/REGISTER.md": text, "/r/ROSTER.md": ROSTER };
    const git = { [shown("3c3c3c3c3")]: { stdout: "fix(x): one\n" }, [shown("0abc123de")]: { stdout: "test: two\n" }, [shown("bbbbbbbb")]: { status: 128, stderr: "fatal: bad revision\n" } };
    const half = fakeIo({ ...git, [LOG]: { stdout: "2026-12-01\tfix(x): one\n" } }, files);
    expect([registersCommand(half.io, "/r/docketkit", ["check", "--closed", ...ARGS.slice(1)]), half.out(), half.err()]).toEqual([
      1,
      "line 3 A1: commit fix(x): one: names a commit not on main: 0abc123de\n",
      "error: 1 finding(s) not settled in /r/REGISTER.md, listed above\n",
    ]);
    // Each hash is resolved in the checkout of the history given, once.
    expect(half.calls.filter((call) => call.line.startsWith("git show -s")).map((call) => [call.line.split(" ").at(-1), call.cwd])).toEqual([
      ["3c3c3c3c3^{commit}", "/c"],
      ["bbbbbbbb^{commit}", "/c"],
      ["0abc123de^{commit}", "/c"],
    ]);
    const status = fakeIo({ ...git, [LOG]: { stdout: "2026-12-01\tfix(x): one\n" } }, files);
    expect([registersCommand(status.io, "/r/docketkit", ["status", ...ARGS.slice(1)]), status.out()]).toEqual([
      0,
      "landed 0, open 1, no active owner 0, filed 0, rejected 0\nopen A1 alice commit fix(x): one (names a commit not on main: 0abc123de)\n",
    ]);
    const whole = fakeIo({ ...git, [LOG]: { stdout: "2026-11-01\ttest: two\n2026-12-01\tfix(x): one\n" } }, files);
    expect([registersCommand(whole.io, "/r/docketkit", ["check", "--closed", "--since", "2026-11-15", ...ARGS.slice(1)]), whole.out(), whole.err()]).toEqual([0, "check --closed: 1 finding(s), each landed, filed or rejected\n", ""]);
  });  // A second commit never pushed, or never fetched into the checkout read, resolves nowhere: the
  // row does not land on its first commit alone, as normalise refuses it.
  it("refuses a landed row whose cells cite a hash no checkout resolves, digits and letters mixed, in either case", () => {
    const text = ["| Id | Disposition | Commit or reason | Owner |", "|---|---|---|---|", "| A1 | commit fix(x): one | 3c3c3c3c3, 20240101, deadbeef, 7A7A7A7A7 (A2) | alice |", ""].join("\n");
    const unresolved = Object.fromEntries(["20240101", "deadbeef", "7A7A7A7A7"].map((hash) => [shown(hash), { status: 128, stderr: "fatal: bad revision\n" }]));
    const fake = fakeIo({ ...unresolved, [shown("3c3c3c3c3")]: { stdout: "fix(x): one\n" }, [LOG]: { stdout: "2026-12-01\tfix(x): one\n" } }, { "/r/REGISTER.md": text, "/r/ROSTER.md": ROSTER });
    expect([registersCommand(fake.io, "/r/docketkit", ["check", "--closed", ...ARGS.slice(1)]), fake.out(), fake.err()]).toEqual([
      1,
      "line 3 A1: commit fix(x): one: names a commit git does not resolve: 7A7A7A7A7\n",
      "error: 1 finding(s) not settled in /r/REGISTER.md, listed above\n",
    ]);
    const status = fakeIo({ ...unresolved, [shown("3c3c3c3c3")]: { stdout: "fix(x): one\n" }, [LOG]: { stdout: "2026-12-01\tfix(x): one\n" } }, { "/r/REGISTER.md": text, "/r/ROSTER.md": ROSTER });
    expect([registersCommand(status.io, "/r/docketkit", ["status", ...ARGS.slice(1)]), status.out()]).toEqual([0, "landed 0, open 1, no active owner 0, filed 0, rejected 0\nopen A1 alice commit fix(x): one (names a commit git does not resolve: 7A7A7A7A7)\n"]);
  });

  it("passes a register whose every row is in its form, landed or owned", () => {
    const fake = fakeIo(
      { [LOG]: { stdout: "2026-12-01\tfix: one\n" }, [SHOW]: { stdout: boardJson({ 7: 47 }) } },
      { "/r/REGISTER.md": register("| A1 | bob | commit fix: one |", "| A2 | alice | open |", "| A3 | alice | waits: a choice |", '| A4 |  | step #7 47 "step 47" |', "| A5 |  | rejected: held |"), "/r/ROSTER.md": ROSTER },
    );
    expect([registersCommand(fake.io, "/r/docketkit", BOARDED), fake.out(), fake.err()]).toEqual([0, "check: 5 finding(s), each in its form, landed, filed, rejected or with an active owner\n", ""]);
  });
  // One cheat per rule: a disposition out of its form, a commit claimed but not on the ref,
  // an open row whose owner is missing, closed or not on the roster, and a waiting one alike.
  it("refuses each row out of its form, each commit not landed, and each open row without an active owner", () => {
    const fake = fakeIo(
      { [LOG]: { stdout: "2026-12-01\tfix: one\n" } },
      {
        "/r/REGISTER.md": register(
          "| A1 | alice | applied |",
          "| A2 | alice | commit fix: never made |",
          "| A3 |  | open |",
          "| A4 | bob | open |",
          "| A5 | ghost | waits: a choice |",
          "| A6 | alice | commit fix: one |",
        ),
        "/r/ROSTER.md": ROSTER,
      },
    );
    expect([registersCommand(fake.io, "/r/docketkit", ARGS), fake.out(), fake.err()]).toEqual([
      1,
      [
        "line 3 A1: applied: not in a form (see: /r/docketkit normalise /r/REGISTER.md /c)",
        "line 4 A2: commit fix: never made: not found on main",
        "line 5 A3: open: no owner",
        "line 6 A4: open: bob is closed",
        "line 7 A5: waits: a choice: ghost is not on the roster",
        "",
      ].join("\n"),
      "error: 5 finding(s) not settled in /r/REGISTER.md, listed above\n",
    ]);
  });
  it("refuses a step no board named holds, or with no board named, with its owner's state", () => {
    const files = { "/r/REGISTER.md": register("| A1 | alice | step #7 47 |", '| A2 | bob | step #7 46 "step 46" |', "| A3 |  | step #25 1 |"), "/r/ROSTER.md": ROSTER };
    const named = fakeIo({ [SHOW]: { stdout: boardJson({ 7: 46 }) } }, files);
    expect([registersCommand(named.io, "/r/docketkit", BOARDED), named.out(), named.err()]).toEqual([
      1,
      ["line 3 A1: step #7 47: not on the boards named", "line 5 A3: step #25 1: not on the boards named; no owner", ""].join("\n"),
      "error: 2 finding(s) not settled in /r/REGISTER.md, listed above\n",
    ]);
    const none = fakeIo({}, files);
    expect([registersCommand(none.io, "/r/docketkit", ARGS), none.out()]).toEqual([
      1,
      ["line 3 A1: step #7 47: no board named", 'line 4 A2: step #7 46 "step 46": no board named; bob is closed', "line 5 A3: step #25 1: no board named; no owner", ""].join("\n"),
    ]);
  });
  // `--closed` asks whether the review is over: an open or waiting row is refused even when its
  // owner is active, and a settled one (landed, filed, rejected) passes.
  it("refuses with --closed every row still open or waiting, whatever its owner, and passes the settled ones", () => {
    const files = {
      "/r/REGISTER.md": register("| A1 | alice | open |", "| A2 | alice | waits: a choice |", "| A3 | bob | commit fix: one |", '| A4 |  | step #7 47 "step 47" |', "| A5 |  | rejected: held |", "| A6 | bob | open |"),
      "/r/ROSTER.md": ROSTER,
    };
    const fake = fakeIo({ [LOG]: { stdout: "2026-12-01\tfix: one\n" }, [SHOW]: { stdout: boardJson({ 7: 47 }) } }, files);
    expect([registersCommand(fake.io, "/r/docketkit", ["check", "--closed", ...BOARDED.slice(1)]), fake.out(), fake.err()]).toEqual([
      1,
      ["line 3 A1: open: still open", "line 4 A2: waits: a choice: still waiting", "line 8 A6: open: still open; bob is closed", ""].join("\n"),
      "error: 3 finding(s) not settled in /r/REGISTER.md, listed above\n",
    ]);
    const settled = fakeIo({ [LOG]: { stdout: "2026-12-01\tfix: one\n" }, [SHOW]: { stdout: boardJson({ 7: 47 }) } }, { ...files, "/r/REGISTER.md": register("| A3 | bob | commit fix: one |", '| A4 |  | step #7 47 "step 47" |', "| A5 |  | rejected: held |") });
    expect([registersCommand(settled.io, "/r/docketkit", ["check", "--board", "/b", "main", "board.json", "--closed", "/r/REGISTER.md", "/r/ROSTER.md", "/c", "main"]), settled.out(), settled.err()]).toEqual([0, "check --closed: 3 finding(s), each landed, filed or rejected\n", ""]);
  });
  it("refuses with --since a commit found only before that day, as ambiguous", () => {
    const fake = fakeIo({ [LOG]: { stdout: "2026-11-30\tfix: one\n" } }, { "/r/REGISTER.md": register("| A1 | alice | commit fix: one |"), "/r/ROSTER.md": ROSTER });
    expect([registersCommand(fake.io, "/r/docketkit", ["check", "--since", "2026-12-01", ...ARGS.slice(1)]), fake.out(), fake.err()]).toEqual([
      1,
      "line 3 A1: commit fix: one: ambiguous, found on main only before 2026-12-01\n",
      "error: 1 finding(s) not settled in /r/REGISTER.md, listed above\n",
    ]);
  });
  it("reads a row written under the table without its leading pipe, and refuses it unsettled", () => {
    const fake = fakeIo({}, { "/r/REGISTER.md": register("| A1 |  | rejected: x |", "A2 |  | open |"), "/r/ROSTER.md": ROSTER });
    expect([registersCommand(fake.io, "/r/docketkit", ARGS), fake.out(), fake.err()]).toEqual([1, "line 4 A2: open: no owner\n", "error: 1 finding(s) not settled in /r/REGISTER.md, listed above\n"]);
  });
  // A row in its form whose own cells say a part is left, or that it has not landed or been
  // filed, is not settled, whatever its disposition says; one cheat per kind of row.
  it("refuses a row in its form whose cells name a part or say it has not landed", () => {
    const fake = fakeIo(
      { [LOG]: { stdout: "2026-12-01\tfix(core): one\n" }, [SHOW]: { stdout: boardJson({ 7: 47 }) } },
      {
        "/r/REGISTER.md": ["| Id | Owner | Disposition | Note |", "|---|---|---|---|", "| A1 | alice | commit fix(core): one | approved, not landed |", "| A2 | alice | step #7 47 | the rest of it stays open |", "| A3 | alice | rejected: held | the rest of it is not filed |", "| A4 | alice | commit fix(core): one | landed whole |", "| A5 | alice | rejected: held | not filed yet |", ""].join("\n"),
        "/r/ROSTER.md": ROSTER,
      },
    );
    expect([registersCommand(fake.io, "/r/docketkit", BOARDED), fake.out(), fake.err()]).toEqual([
      1,
      ["line 3 A1: commit fix(core): one: its cells say not landed", 'line 4 A2: step #7 47: names a part ("rest of" in "the rest of it stays open"); split it into rows', 'line 5 A3: rejected: held: names a part ("rest of" in "the rest of it is not filed"); split it into rows', ""].join("\n"),
      "error: 3 finding(s) not settled in /r/REGISTER.md, listed above\n",
    ]);
  });
  // `status` gives a row its cells' caution only where its disposition would settle it, as `check` does.
  it("gives in status the cells' caution of a settling row alone, none of an open or unread one", () => {
    const fake = fakeIo(
      { [LOG]: { stdout: "2026-12-01\tfix(core): one\n" } },
      { "/r/REGISTER.md": ["| Id | Owner | Disposition | Note |", "|---|---|---|---|", "| A1 | alice | landed | not landed, part b |", "| A2 | alice | open | approved, not landed |", "| A3 | alice | commit fix(core): one | approved, not landed |", ""].join("\n"), "/r/ROSTER.md": ROSTER },
    );
    expect([registersCommand(fake.io, "/r/docketkit", ["status", ...ARGS.slice(1)]), fake.out()]).toEqual([
      0,
      ["landed 0, open 3, no active owner 0, filed 0, rejected 0", "open A1 alice landed", "open A2 alice open", "open A3 alice commit fix(core): one (its cells say not landed)", ""].join("\n"),
    ]);
  });
  // A register may write its prose left of the disposition: the guard reads every cell but the
  // Id, the Owner and the disposition, a column of commits in other words included.
  it.each([
    ["| Id | Note | Disposition | Owner |", "| A1 | approved, not landed | commit fix(core): one | alice |", "line 3 A1: commit fix(core): one: its cells say not landed\n"],
    ["| Id | Owner | Disposition | Note |", "| A1 | alice | commit fix(core): one | b: done. a: deferred to #7 step 9 |", 'line 3 A1: commit fix(core): one: names a part ("b:" in "b: done. a: deferred to #7 step 9"); split it into rows\n'],
    ["| Id | Note | Disposition | Owner |", "| A1 | not on `main` | commit fix(core): one | alice |", "line 3 A1: commit fix(core): one: its cells say not landed\n"],
    ["| Id | Commit group | Disposition | Owner |", "| A1 | fix(x): y (part 1); part 2 not landed | commit fix(core): one | alice |", 'line 3 A1: commit fix(core): one: names a part ("part" in "fix(x): y (part 1); part 2 not landed"); split it into rows\n'],
  ])("refuses a row whose cell beside the disposition, left or right, says a part or not landed: %s", (header, line, said) => {
    const fake = fakeIo({ [LOG]: { stdout: "2026-12-01\tfix(core): one\n" } }, { "/r/REGISTER.md": [header, "|---|---|---|---|", line, ""].join("\n"), "/r/ROSTER.md": ROSTER });
    expect([registersCommand(fake.io, "/r/docketkit", ARGS), fake.out(), fake.err()]).toEqual([1, said, "error: 1 finding(s) not settled in /r/REGISTER.md, listed above\n"]);
  });
  it("files a step whose cell quotes a title naming a part", () => {
    const fake = fakeIo(
      { [LOG]: { stdout: "" }, [SHOW]: { stdout: boardJson({ 7: ["Measure the size of each part of the module"] }) } },
      { "/r/REGISTER.md": ["| Id | Owner | Disposition | Note |", "|---|---|---|---|", '| A1 | alice | step #7 1 | "Measure the size of each part" |', ""].join("\n"), "/r/ROSTER.md": ROSTER },
    );
    expect([registersCommand(fake.io, "/r/docketkit", BOARDED), fake.out(), fake.err()]).toEqual([0, "check: 1 finding(s), each in its form, landed, filed, rejected or with an active owner\n", ""]);
  });
  // An open or waiting row is not settled by its disposition, so its cells caution nothing: it is
  // held only to its owner, and, with --closed, to being closed.
  it("holds an open or waiting row to its owner alone, whatever its cells say", () => {
    const text = ["| Id | Owner | Disposition | Note |", "|---|---|---|---|", "| A1 | alice | open | approved, not landed |", "| A2 | alice | waits: #7 step 3 | the rest stays |", ""].join("\n");
    const fake = fakeIo({}, { "/r/REGISTER.md": text, "/r/ROSTER.md": ROSTER });
    expect([registersCommand(fake.io, "/r/docketkit", ARGS), fake.out(), fake.err()]).toEqual([0, "check: 2 finding(s), each in its form, landed, filed, rejected or with an active owner\n", ""]);
  });
  it("names a row out of its form as such, whatever its cells say", () => {
    const fake = fakeIo({}, { "/r/REGISTER.md": ["| Id | Owner | Disposition | Note |", "|---|---|---|---|", "| A1 | alice | landed | not landed, part b |", ""].join("\n"), "/r/ROSTER.md": ROSTER });
    expect([registersCommand(fake.io, "/r/docketkit", ARGS), fake.out()]).toEqual([1, "line 3 A1: landed: not in a form (see: /r/docketkit normalise /r/REGISTER.md /c)\n"]);
  });
  it("names a row out of its form once, even without an owner", () => {
    const fake = fakeIo({}, { "/r/REGISTER.md": register("| A1 |  |  |"), "/r/ROSTER.md": ROSTER });
    expect([registersCommand(fake.io, "/r/docketkit", ARGS), fake.out()]).toEqual([1, "line 3 A1: (empty): not in a form (see: /r/docketkit normalise /r/REGISTER.md /c)\n"]);
  });
  it("shell-quotes the paths of its hint", () => {
    const fake = fakeIo({}, { "/r/a b's.md": register("| A1 |  | applied |"), "/r/ROSTER.md": ROSTER });
    expect([registersCommand(fake.io, "/r/docketkit", ["check", "/r/a b's.md", "/r/ROSTER.md", "/c d", "main"]), fake.out()]).toEqual([
      1,
      "line 3 A1: applied: not in a form (see: /r/docketkit normalise '/r/a b'\\''s.md' '/c d')\n",
    ]);
  });
  it("reads every history named, and hints the first checkout", () => {
    const fake = fakeIo(
      { [LOG]: { stdout: "2026-12-01\tfix: one\n" }, "git log --reverse --format=%cs%x09%s --end-of-options dev": { stdout: "2026-12-01\tfix: two\n" } },
      { "/r/REGISTER.md": register("| A1 | alice | commit fix: two |", "| A2 | alice | applied |", "| A3 | alice | commit fix: three |"), "/r/ROSTER.md": ROSTER },
    );
    expect([registersCommand(fake.io, "/r/docketkit", [...ARGS, "/p", "dev"]), fake.out()]).toEqual([
      1,
      ["line 4 A2: applied: not in a form (see: /r/docketkit normalise /r/REGISTER.md /c)", "line 5 A3: commit fix: three: not found on main, dev", ""].join("\n"),
    ]);
  });
  it("names the tool by the command it was run as, shell-quoted, in the hint it gives", () => {
    const fake = fakeIo({ [LOG]: { stdout: "" } }, { "/r/REGISTER.md": register("| A1 |  | applied |"), "/r/ROSTER.md": ROSTER });
    expect([registersCommand(fake.io, "/my tools/docketkit", ARGS), fake.out()]).toEqual([1, "line 3 A1: applied: not in a form (see: '/my tools/docketkit' normalise /r/REGISTER.md /c)\n"]);
  });
  it("names the owner's state beside a commit not found, when the owner is not active", () => {
    const fake = fakeIo(
      { [LOG]: { stdout: "" } },
      { "/r/REGISTER.md": register("| A1 | bob | commit fix: a |", "| A2 |  | commit fix: b |", "| A3 | ghost | commit fix: c |", "| A4 | alice | commit fix: d |"), "/r/ROSTER.md": ROSTER },
    );
    expect([registersCommand(fake.io, "/r/docketkit", ARGS), fake.out()]).toEqual([
      1,
      [
        "line 3 A1: commit fix: a: not found on main; bob is closed",
        "line 4 A2: commit fix: b: not found on main; no owner",
        "line 5 A3: commit fix: c: not found on main; ghost is not on the roster",
        "line 6 A4: commit fix: d: not found on main",
        "",
      ].join("\n"),
    ]);
  });
  it("refuses a usage it does not know, and reads no file", () => {
    const fake = fakeIo({});
    expect([registersCommand(fake.io, "/r/docketkit", ARGS.slice(0, 4)), fake.err(), fake.calls]).toEqual([
      2,
      "error: expected: status, check, tsv, normalise, rows, close, record, link, history or query, with its arguments (see: /r/docketkit --help)\n",
      [],
    ]);
  });
  it("reads the files and the history as status does", () => {
    const missing = fakeIo({}, { "/r/ROSTER.md": ROSTER });
    expect([registersCommand(missing.io, "/r/docketkit", ARGS), missing.err()]).toEqual([1, "error: cannot read /r/REGISTER.md: no such file\n"]);
    const denied = fakeIo({}, { "/r/REGISTER.md": { kind: "denied" }, "/r/ROSTER.md": ROSTER });
    expect([registersCommand(denied.io, "/r/docketkit", ARGS), denied.err()]).toEqual([1, "error: cannot read /r/REGISTER.md: permission denied\n"]);
    const broken = fakeIo({ [LOG]: { status: 128, stderr: "fatal: bad revision 'main'\n" } }, { "/r/REGISTER.md": register("| A1 |  | open |"), "/r/ROSTER.md": ROSTER });
    expect([registersCommand(broken.io, "/r/docketkit", ARGS), broken.err()]).toEqual([1, "error: cannot read the history of main in /c: fatal: bad revision 'main'\n"]);
  });
});
