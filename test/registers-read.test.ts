import { describe, expect, it } from "vitest";
import { cellsOf, parseDisposition, readRegister, readRoster } from "../src/registers/read.ts";

describe("cellsOf", () => {
  it("splits a row on its pipes, trimmed, the outer ones apart", () => {
    expect(cellsOf("| a | b c |  |")).toEqual(["a", "b c", ""]);
  });
  it("keeps an escaped pipe inside its cell, unescaped", () => {
    expect(cellsOf("| a \\| b | c |")).toEqual(["a | b", "c"]);
  });
  it("reads a row without its outer pipes", () => {
    expect(cellsOf("a | b")).toEqual(["a", "b"]);
  });
  // GitHub renders `| x \\| y |` as one cell "x | y" and an empty one (its markdown API, mode gfm,
  // December 2026): a backslash before a pipe escapes it whatever precedes, and the table leaves every
  // other backslash to the cell's text.
  it("reads a backslash before a pipe as escaping it whatever precedes it, as GitHub does", () => {
    expect([cellsOf("| a \\\\| b |"), cellsOf("| a \\\\ b | c \\ |")]).toEqual([["a \\| b"], ["a \\\\ b", "c \\"]]);
  });
  it("reads a row with one outer pipe, either one", () => {
    expect([cellsOf("| a | b"), cellsOf("a | b |")]).toEqual([
      ["a", "b"],
      ["a", "b"],
    ]);
  });
  it("reads a row's outer pipes past the spaces around them", () => {
    expect(cellsOf("  | a | b |  ")).toEqual(["a", "b"]);
  });
});

describe("parseDisposition", () => {
  it.each([
    ["open", { kind: "open" }],
    ["commit fix(cli): read the register", { kind: "commit", subject: "fix(cli): read the register" }],
    ["step #7 47", { kind: "step", card: 7, step: 47 }],
    ['step #7 47 "the cache\'s peak size"', { kind: "step", card: 7, step: 47, quote: "the cache's peak size" }],
    ["step #5 3", { kind: "step", card: 5, step: 3 }],
    ["step #123456 654321", { kind: "step", card: 123456, step: 654321 }],
    ["rejected: the code already holds it", { kind: "rejected", reason: "the code already holds it" }],
    ["waits: the owner's choice of order", { kind: "waits", what: "the owner's choice of order" }],
  ])("reads %j", (text, disposition) => {
    expect(parseDisposition(text)).toStrictEqual(disposition);
  });
  // Each near miss of a form, so that a looser reader shows: case, a missing or extra space,
  // an empty argument, a step with a zero, a leading zero or a sign, a colon missing or added.
  it.each([
    "",
    "Open",
    "open ",
    " open",
    "opened",
    "commit",
    "commit ",
    "Commit fix: x",
    "commit  fix: x",
    "commits fix: x",
    "step #7",
    "step 7 47",
    " step #7 47",
    "a step #7 47",
    "step #9007199254740993 1",
    "step #1234567 1",
    "step #1 1234567",
    "step #7 47 ",
    'step #7 47 ""',
    'step #7 47 "a',
    'step #7 47 "a" b',
    'step #7 47"a"',
    'step #7 47  "a"',
    "step #7  47",
    "step #0 47",
    "step #7 0",
    "step #07 47",
    "step #7 0297",
    "step #-7 47",
    "step #7 2a",
    "steps #7 47",
    "rejected",
    "rejected:",
    "rejected: ",
    "rejected the code holds it",
    "Rejected: x",
    "rejected:x",
    "waits",
    "waits:",
    "waits: ",
    "waits x",
    "waits:x",
    "**applied**",
    "applied 3c3c3c3c3",
  ])("leaves %j unread", (text) => {
    expect(parseDisposition(text)).toEqual({ kind: "unread", text });
  });
});

/** A register of one table, its rows given. */
function register(header: string, ...rows: readonly string[]): string {
  const width = header.split("|").length - 2;
  return ["# Register", "", "Some prose | with a pipe.", "", header, `|${"---|".repeat(width)}`, ...rows, ""].join("\n");
}

describe("readRegister", () => {
  it("bounds a long id inside its problem, the problem's own words kept whole", () => {
    const id = "A".repeat(250);
    expect(readRegister(register("| Id | Disposition |", `| ${id} | open |`, "| B1 | open |", `| ${id} | open |`)).problems).toEqual([`line 9: ${"A".repeat(200)} already on line 7, apart from its rows`]);
  });
  it("reads the id, the disposition and the owner of each row, by header name", () => {
    const text = register("| Group | ID | Owner | Disposition |", "| C1 | R1 | alice | open |", "| C2 | R2 |  | step #7 47 |");
    expect(readRegister(text)).toEqual({
      rows: [
        { id: "R1", line: 7, owner: "alice", disposition: { kind: "open" }, commits: [], after: [], beside: ["C1"] },
        { id: "R2", line: 8, owner: undefined, disposition: { kind: "step", card: 7, step: 47 }, commits: [], after: [], beside: ["C2"] },
      ],
      problems: [],
      skipped: [],
    });
  });
  it("keeps the cells right of the disposition", () => {
    expect(readRegister(register("| Id | Disposition | Commit | Note |", "| A1 | applied | 3c3c3c3c3 | note 11 |")).rows).toEqual([
      { id: "A1", line: 7, owner: undefined, disposition: { kind: "unread", text: "applied" }, commits: ["3c3c3c3c3"], after: ["3c3c3c3c3", "note 11"], beside: ["3c3c3c3c3", "note 11"] },
    ]);
  });
  it("reads the cells of every column headed Commit, Commits, Fix commit or Fix commits alone, wherever it stands, and no column of prose", () => {
    expect(readRegister(register("| Commits | Id | Disposition | Fix commit | Note | Commitment |", "| a1 | A1 | applied | b2 | c3 | d4 |")).rows[0]?.commits).toEqual(["a1", "b2"]);
    expect(readRegister(register("| commit | Id | Disposition | FIX COMMITS | Commit or step or reason | Commit (if any) | Fix's commit |", "| a1 | A1 | applied | b2 | c3 | d4 | e5 |")).rows[0]?.commits).toEqual(["a1", "b2"]);
  });
  it("keeps the Owner and the Id cells out of the cells right of the disposition", () => {
    expect(readRegister(register("| Id | Disposition | Owner |", "| A1 | rejected | p |")).rows[0]?.after).toEqual([]);
    expect(readRegister(register("| Disposition | Note | Owner | Id |", "| open | see 3c3c3c3c3 | p | A1 |")).rows).toEqual([
      { id: "A1", line: 7, owner: "p", disposition: { kind: "open" }, commits: [], after: ["see 3c3c3c3c3"], beside: ["see 3c3c3c3c3"] },
    ]);
  });
  it("reads a register without an owner column, every owner absent", () => {
    expect(readRegister(register("| id | disposition |", "| D1 | open |")).rows).toEqual([{ id: "D1", line: 7, owner: undefined, disposition: { kind: "open" }, commits: [], after: [], beside: [] }]);
  });
  it("reads every table that has both columns, and skips the others", () => {
    const text = [
      "| Group | Outcome |",
      "|---|---|",
      "| K1 | reproduced |",
      "",
      "| Id | Disposition |",
      "|---|---|",
      "| A1 | open |",
      "",
      "| Id | Disposition |",
      "| --- | --- |",
      "| A2 | rejected: held |",
    ].join("\n");
    expect(readRegister(text)).toEqual({
      rows: [
        { id: "A1", line: 7, owner: undefined, disposition: { kind: "open" }, commits: [], after: [], beside: [] },
        { id: "A2", line: 11, owner: undefined, disposition: { kind: "rejected", reason: "held" }, commits: [], after: [], beside: [] },
      ],
      problems: [],
      skipped: [1],
    });
  });
  // GFM reads a table written without its outer pipes: a line holding a pipe over a separator
  // row of as many cells, pipes at either end optional; prose holding a pipe is no table.
  it("reads a table written wholly without leading pipes, beside one with them", () => {
    const text = ["| Id | Disposition |", "|---|---|", "| A1 | rejected: held |", "", "Id | Disposition", "---|---", "A2 | open", ""].join("\n");
    expect(readRegister(text)).toStrictEqual({
      rows: [
        { id: "A1", line: 3, owner: undefined, disposition: { kind: "rejected", reason: "held" }, commits: [], after: [], beside: [] },
        { id: "A2", line: 7, owner: undefined, disposition: { kind: "open" }, commits: [], after: [], beside: [] },
      ],
      problems: [],
      skipped: [],
    });
  });
  it.each([
    [["Id | Disposition", "|---|---|", "A1 | open"], "a header without pipes over a separator with them"],
    [["Id | Disposition |", ":---|---:", "| A1 | open |"], "a header closed only on its right, over an aligned separator"],
  ])("reads the table %j: %s", (lines) => {
    expect(readRegister([...lines, ""].join("\n")).rows.map((row) => [row.id, row.line])).toEqual([["A1", 3]]);
  });
  it.each([
    [["Some prose | with a pipe.", "More prose | again.", "", "| Id | Disposition |", "|---|---|", "| A1 | open |"]],
    [["Some prose | with a pipe.", "| Id | Disposition |", "|---|---|", "| A1 | open |"]],
    [["a | b | c", "---|---", "| Id | Disposition |", "|---|---|", "| A1 | open |"]],
    [["- a | b", "---|---", "", "| Id | Disposition |", "|---|---|", "| A1 | open |"]],
  ])("reads prose holding a pipe as prose: %j", (lines) => {
    const read = readRegister([...lines, ""].join("\n"));
    expect([read.rows.map((row) => row.id), read.problems]).toEqual([["A1"], []]);
  });
  it.each(["\tA8 | open |", "  \tA7 | open |", "    A6 | open |"])("ends a table at a line of indented code under it: %j", (line) => {
    const read = readRegister(["| Id | Disposition |", "|---|---|", "| A1 | open |", line, ""].join("\n"));
    expect([read.rows.map((row) => row.id), read.problems]).toEqual([["A1"], []]);
  });
  // Indented four columns, a line is code at top level and the content of a list item: it ends a
  // table and is read as no row, and a table there is refused, never skipped in silence.
  it("reads a line indented four columns as no row, and refuses a table indented so", () => {
    const text = ["    | Id | Disposition |", "    |---|---|", "    | X1 | open |", "", "| Id | Disposition |", "|---|---|", "| A1 | open |", "    A9 | commit fix: x |", "\tA8 | open |", ""].join("\n");
    const read = readRegister(text);
    expect([read.rows.map((row) => row.id), read.problems]).toEqual([["A1"], ["line 1: a table indented four columns or more (code at top level, a table in a list item), which this tool does not read"]]);
  });
  it.each([
    [["- Follow-ups:", "", "    | Id | Disposition |", "    |---|---|", "    | A2 | open |"], 7],
    [["1. Follow-ups:", "", "     | Id | Disposition |", "     |---|---|", "     | A2 | open |"], 7],
    [["- Items:", "  - Follow-ups:", "", "      | Id | Disposition |", "      |---|---|", "      | A2 | open |"], 8],
    [["- Follow-ups:", "", "\t| Id | Disposition |", "\t|---|---|", "\t| A2 | open |"], 7],
    [["prose", "    Id | Disposition", "---|---", "A2 | open"], 6],
    [["- Follow-ups:", "", "    Id | Disposition", "    ---|---", "    A2 | open"], 7],
  ])("refuses a table in a list item's content or indented four columns, once: %j", (lines, at) => {
    const read = readRegister(["| Id | Disposition |", "|---|---|", "| A1 | rejected: held |", "", ...lines, ""].join("\n"));
    expect([read.rows.map((row) => row.id), read.problems]).toEqual([["A1"], [`line ${String(at)}: a table indented four columns or more (code at top level, a table in a list item), which this tool does not read`]]);
  });
  // A table GitHub shows inside a block quote or a list item, a header over a delimiter row with
  // or without pipes, is refused, never skipped in silence.
  it.each([
    [["> | Id | Disposition |", "> |---|---|", "> | A2 | open |"], 5, []],
    [["- | Id | Disposition |", "  |---|---|", "  | A2 | open |"], 5, ["line 6: lines opening with a pipe that form no table"]],
    [["Prose.", "", "  > > | Id | Disposition |", "  > > |---|---|", "  > > | A2 | open |"], 7, []],
    [[">| Id | Disposition |", ">  >|---|---|"], 5, []],
    [["10) Id | Disposition", "    ---|---", "    A2 | open"], 5, []],
    [["> Id | Disposition", "> ---|---", "> A2 | open"], 5, []],
    [["- Id | Disposition", "  ---|---", "  A2 | open"], 5, []],
    [["*\tId | Disposition", "  ---|---"], 5, []],
    [["> Id | Disposition", ">---|---"], 5, []],
    // Quotes and items nested in one line, as GitHub shows them (probed in December 2026): a table each.
    [["> - | Id | Disposition |", ">   |---|---|", ">   | A2 | open |"], 5, []],
    [["- > | Id | Disposition |", "  > |---|---|", "  > | A2 | open |"], 5, []],
    [["1. > | Id | Disposition |", "   > |---|---|", "   > | A2 | open |"], 5, []],
    // Indented code inside a quote, which GitHub shows as code: refused under the same words.
    [[">     | a | b |", ">     |---|---|"], 5, []],
  ])("refuses a table or code inside a block quote or a list item, once for its lines: %j", (lines, at, more) => {
    const read = readRegister(["| Id | Disposition |", "|---|---|", "| A1 | open |", "", ...lines, ""].join("\n"));
    expect(read.problems).toEqual([`line ${String(at)}: a table or code inside a block quote or a list item, which this tool does not read`, ...more]);
  });
  // Indented, a line opening with a pipe is a row GitHub shows in a list item, delimiter or none.
  it("refuses an indented line opening with a pipe over no delimiter row", () => {
    expect(readRegister(["| Id | Disposition |", "|---|---|", "| A1 | open |", "", "- Follow-ups:", "", "    | A2 | open |", ""].join("\n")).problems).toEqual(["line 7: a table indented four columns or more (code at top level, a table in a list item), which this tool does not read"]);
  });
  // A quote's tables one after the other, a header over a delimiter each, are said once for the group.
  it("says a group of quoted lines once, a second header in it included", () => {
    expect(readRegister(["| Id | Disposition |", "|---|---|", "| A1 | open |", "", "> a | b", "> ---|---", "> c | d", "> ---|---", "", "> e | f", "> ---|---", ""].join("\n")).problems).toEqual(["line 5: a table or code inside a block quote or a list item, which this tool does not read", "line 10: a table or code inside a block quote or a list item, which this tool does not read"]);
  });
  it.each([
    [["- Id | Disposition", "--- | ---"]],
    [["    a | b"]],
  ])("reads a lazy delimiter at the margin, or a register's last line indented without a newline, as no table: %j", (lines) => {
    expect(readRegister(["| Id | Disposition |", "|---|---|", "| A1 | open |", "", ...lines].join("\n")).problems).toEqual([]);
  });
  // A list item's marker with nothing after it opens a block, and ends a table, as GFM reads it.
  it.each(["10.", "-", ">"])("ends a table at a list item or a quote with nothing after its marker: %j", (line) => {
    const read = readRegister(["| Id | Disposition |", "|---|---|", "| A1 | open |", line, ""].join("\n"));
    expect([read.rows.map((row) => row.id), read.problems]).toEqual([["A1"], []]);
  });
  it("refuses a line opening with `<` holding a pipe under a table, and reads one under no table as prose", () => {
    const read = readRegister(["| Id | Disposition |", "|---|---|", "| A1 | open |", "<b>A9</b> | open |", "", "<b>x</b> | y", ""].join("\n"));
    expect([read.rows.map((row) => row.id), read.problems]).toEqual([["A1"], ["line 4: a line opening with `<` holding a pipe under a table, which this tool does not read"]]);
  });
  // An HTML block runs to a blank line: a fence in it is its text on GitHub, not a fence.
  it.each([
    [["<details>", "```", "</details>"], ["line 6: a fence inside an HTML block, which this tool does not read"]],
    [["<details>", "text", "~~~"], ["line 7: a fence inside an HTML block, which this tool does not read"]],
    [["<details>", "", "```", "x", "```"], []],
    [["text", "```", "x", "```"], []],
    [["<details>", "  ", "```", "x", "```"], []],
    [["text <b>x</b>", "```", "x", "```"], []],
  ])("refuses a fence inside an HTML block, and reads one after its blank line: %j", (lines, problems) => {
    expect(readRegister(["| Id | Disposition |", "|---|---|", "| A1 | open |", "", ...lines, ""].join("\n")).problems).toEqual(problems);
  });
  // One pipe line in a quote or an item over no delimiter row is quote or item text on GitHub.
  it.each([["> | A1 | commit fix(x): y |"], [">| A2 | open |", ">  >| A3 | open |"], ["1. | A2 | open |"], ["-  | A2 | open |"]])("reads quoted or listed pipe lines over no delimiter row as text: %j", (...lines) => {
    expect(readRegister(["| Id | Disposition |", "|---|---|", "| A1 | open |", "", ...lines, ""].join("\n")).problems).toEqual([]);
  });
  it("lists the problems in the text's order, whichever part of the reader finds each", () => {
    expect(readRegister(["| x |", "", "> | Id | Disposition |", "> |---|---|", "", "| Id | Disposition |", "|---|---|", "| A1 | open |", ""].join("\n")).problems).toEqual([
      "line 1: lines opening with a pipe that form no table",
      "line 3: a table or code inside a block quote or a list item, which this tool does not read",
    ]);
  });
  it.each([
    [["Note", "|---|"], ["line 6: lines opening with a pipe that form no table"]],
    [["- Id | Disposition", "---|---", "A9 | open"], []],
    [["  | A9 | open |"], ["line 5: lines opening with a pipe that form no table"]],
  ])("opens no table at a line without a pipe or opening another block, and refuses an indented pipe alone: %j", (lines, problems) => {
    expect(readRegister(["| Id | Disposition |", "|---|---|", "| A1 | open |", "", ...lines, ""].join("\n")).problems).toEqual(problems);
  });
  it("refuses a quoted table row on a register's first line, and reads a last line holding a pipe as prose", () => {
    expect(readRegister(["> | Id | Disposition |", "> |---|---|", "", "| Id | Disposition |", "|---|---|", "| A1 | open |"].join("\n")).problems).toEqual(["line 1: a table or code inside a block quote or a list item, which this tool does not read"]);
    expect(readRegister(["| Id | Disposition |", "|---|---|", "| A1 | open |", "", "Prose | with a pipe"].join("\n")).problems).toEqual([]);
  });
  // An unclosed fence hides the rest of the register, as on GitHub; a pipe in what it hides is said.
  it("refuses a fence never closed over a line opening with a pipe", () => {
    const text = ["| Id | Disposition |", "|---|---|", "| A1 | open |", "", "```", "| A2 | open |", ""].join("\n");
    expect(readRegister(text).problems).toEqual(["line 5: a fence never closed, over lines opening with a pipe"]);
    expect(readRegister(["| Id | Disposition |", "|---|---|", "| A1 | open |", "", "```", "prose", ""].join("\n")).problems).toEqual([]);
    expect(readRegister(["| Id | Disposition |", "|---|---|", "| A1 | open |", "", "```", "  | A2 | open |", ""].join("\n")).problems).toEqual(["line 5: a fence never closed, over lines opening with a pipe"]);
    expect(readRegister(["| Id | Disposition |", "|---|---|", "| A1 | open |", "", "```", "prose ending with a pipe |", ""].join("\n")).problems).toEqual([]);
  });
  it("refuses lines opening with a pipe whose second line is not a separator", () => {
    const text = ["| Id | Disposition |", "| A1 | open |", ""].join("\n");
    expect(readRegister(text)).toEqual({ rows: [], problems: ["line 1: lines opening with a pipe that form no table"], skipped: [] });
  });
  it("refuses a row appended after a blank line, a table read before it", () => {
    expect(readRegister(`${register("| Id | Disposition |", "| A1 | open |")}\n| A2 | open |\n`)).toEqual({
      rows: [{ id: "A1", line: 7, owner: undefined, disposition: { kind: "open" }, commits: [], after: [], beside: [] }],
      problems: ["line 9: lines opening with a pipe that form no table"],
      skipped: [],
    });
  });
  // A separator of another count of cells than its header's, or a cell of no dash or of two.
  it.each(["|---|", "|---|---|---|", "| - - | --- |", "| : | --- |", "| --- | :: |", "| -:- | --- |"])("refuses a table whose separator is %j", (separator) => {
    expect(readRegister(["| Id | Disposition |", separator, "| A1 | open |", ""].join("\n"))).toEqual({ rows: [], problems: ["line 1: lines opening with a pipe that form no table"], skipped: [] });
  });
  it("reads a separator's alignments", () => {
    expect(readRegister(["| Id | Disposition |", "|:---|:---:|", "| A1 | open |", ""].join("\n")).problems).toEqual([]);
    expect(readRegister(["| Id | Disposition |", "| ---: | - |", "| A1 | open |", ""].join("\n")).problems).toEqual([]);
  });
  it.each(["```", "~~~"])("skips a table inside a %s fence", (fence) => {
    const text = [fence, "| Id | Disposition |", "|---|---|", "| X1 | open |", fence, "| Id | Disposition |", "|---|---|", "| A1 | open |", ""].join("\n");
    expect(readRegister(text)).toEqual({ rows: [{ id: "A1", line: 8, owner: undefined, disposition: { kind: "open" }, commits: [], after: [], beside: [] }], problems: [], skipped: [] });
  });
  // CommonMark's fences: at most three spaces before a run of three or more of one character,
  // closed only by a run of the same character at least as long with nothing after it but spaces.
  it.each([
    [["````", "```", "| Id | Disposition |", "|---|---|", "| X1 | open |", "````"], "a shorter run inside a longer fence"],
    [["```", "``` x", "| Id | Disposition |", "|---|---|", "| X1 | open |", "````  "], "a run followed by text, then a longer run and spaces"],
    [["~~~~", "~~~", "| Id | Disposition |", "|---|---|", "| X1 | open |", "~~~~~"], "a shorter tilde run"],
    [["```", "    ```", "| Id | Disposition |", "|---|---|", "| X1 | open |", "   ```"], "a run indented four spaces"],
  ])("reads the fence %j whole: %s", (fenced) => {
    const text = [...fenced, "| Id | Disposition |", "|---|---|", "| A1 | open |", ""].join("\n");
    expect(readRegister(text).rows.map((row) => row.id)).toEqual(["A1"]);
  });
  // A fence's info string may hold a backtick after tildes; after backticks it may not.
  it("opens a fence of tildes whose info string holds a backtick", () => {
    const text = ["~~~ a`b", "| Id | Disposition |", "|---|---|", "| X1 | open |", "~~~", "| Id | Disposition |", "|---|---|", "| A1 | open |", ""].join("\n");
    expect(readRegister(text).rows.map((row) => row.id)).toEqual(["A1"]);
  });
  // A register saved with CRLF line ends: each fence line ends in a carriage return, which is no
  // character of an info string.
  it("reads the fences of a register whose lines end in CRLF", () => {
    const text = ["| Id | Disposition |", "|---|---|", "| A1 | open |", "", "```", "| Id | Disposition |", "|---|---|", "| X1 | open |", "```", ""].join("\r\n");
    expect(readRegister(text)).toStrictEqual({ rows: [{ id: "A1", line: 3, owner: undefined, disposition: { kind: "open" }, commits: [], after: [], beside: [] }], problems: [], skipped: [] });
  });
  it.each([["    ```"], ["``"], ["``` a`b"], ["\t```"]])("opens no fence at %j", (line) => {
    const text = [line, "| Id | Disposition |", "|---|---|", "| A1 | open |", ""].join("\n");
    expect(readRegister(text).rows.map((row) => row.id)).toEqual(["A1"]);
  });
  it("ends a fence only at its own marker", () => {
    const text = ["```", "~~~", "| Id | Disposition |", "|---|---|", "| X1 | open |", "```", "| Id | Disposition |", "|---|---|", "| A1 | open |", ""].join("\n");
    expect(readRegister(text).rows.map((row) => row.id)).toEqual(["A1"]);
  });
  // GFM reads a row without its closing pipe; a row cut short shows as a row of another count of
  // cells, which is what is refused. A row cut inside its last cell keeps its count, and reads
  // as whole: the one cut no reader of the text alone can see.
  it("reads a row without its closing pipe that has the header's cells, and refuses one of another count", () => {
    const text = register("| Id | Disposition | Note |", "| A1 | open | a", "| A2 | rej", "| A3 | open", "| A4 | open | a \\|", "| A5 | open | not fini");
    expect(readRegister(text)).toEqual({
      rows: [
        { id: "A1", line: 7, owner: undefined, disposition: { kind: "open" }, commits: [], after: ["a"], beside: ["a"] },
        { id: "A4", line: 10, owner: undefined, disposition: { kind: "open" }, commits: [], after: ["a |"], beside: ["a |"] },
        { id: "A5", line: 11, owner: undefined, disposition: { kind: "open" }, commits: [], after: ["not fini"], beside: ["not fini"] },
      ],
      problems: ["line 8: 2 cells, the header has 3", "line 9: 2 cells, the header has 3"],
      skipped: [],
    });
  });
  it("keeps a backslash that ends a row, escaping nothing", () => {
    expect(readRegister(register("| Id | Disposition | Note |", "| A1 | open | x\\")).rows.map((row) => row.after)).toEqual([["x\\"]]);
  });
  it("opens a fence only at a line's start, indented or not, and reads no table inside it", () => {
    const text = ["# Register", "", "a ```b``` c", "", "| Id | Disposition |", "|---|---|", "| A1 | open |", "", "   ```", "| not | a table |", "   ```", ""].join("\n");
    expect(readRegister(text)).toEqual({ rows: [{ id: "A1", line: 7, owner: undefined, disposition: { kind: "open" }, commits: [], after: [], beside: [] }], problems: [], skipped: [] });
  });
  it("names a cell written after a row's closing pipe, which GFM drops", () => {
    expect(readRegister(register("| Id | Disposition | Note |", "| A1 |  | x | open", "| A2 | open | x | y |", "| A3 | open | x |  | z")).problems).toEqual([
      "line 7: 4 cells, the header has 3: the last sits after the row's closing pipe, where GFM drops it",
      "line 8: 4 cells, the header has 3",
      "line 9: 5 cells, the header has 3",
    ]);
  });
  it("reads every row of a table written without closing pipes", () => {
    const text = ["| Id | Group | Impact | Disposition |", "|---|---|---|---|", "| R6 | G01 | major | applied, landed at 6f6f6f6f6 ", "| R10 | G01 | major | open", ""].join("\n");
    expect(readRegister(text)).toEqual({
      rows: [
        { id: "R6", line: 3, owner: undefined, disposition: { kind: "unread", text: "applied, landed at 6f6f6f6f6" }, commits: [], after: [], beside: ["G01", "major"] },
        { id: "R10", line: 4, owner: undefined, disposition: { kind: "open" }, commits: [], after: [], beside: ["G01", "major"] },
      ],
      problems: [],
      skipped: [],
    });
  });
  it("refuses a header or a separator without its closing pipe", () => {
    expect(readRegister(["| Id | Disposition", "|---|---|", "| A1 | open |", ""].join("\n")).problems).toEqual(["line 1: lines opening with a pipe that form no table"]);
    expect(readRegister(["| Id | Disposition |", "|---|---", "| A1 | open |", ""].join("\n")).problems).toEqual(["line 1: lines opening with a pipe that form no table"]);
  });
  // A line of the separator's characters but for one, and a line that holds them all but a dash.
  it.each(["| a-b | c |", "| x |---|", "|---| x", "| : | : |"])("reads no table whose second line is %j", (separator) => {
    expect(readRegister(["| Id | Disposition |", separator, "| A1 | open |", ""].join("\n"))).toEqual({ rows: [], problems: ["line 1: lines opening with a pipe that form no table"], skipped: [] });
  });
  it("reads a separator a tab ends, and a table indented", () => {
    expect(readRegister(["| Id | Disposition |", "|---|---|\t", "| A1 | open |", "", "  | Id | Disposition |", "  |---|---|", "  | A2 | open |", ""].join("\n")).rows).toEqual([
      { id: "A1", line: 3, owner: undefined, disposition: { kind: "open" }, commits: [], after: [], beside: [] },
      { id: "A2", line: 7, owner: undefined, disposition: { kind: "open" }, commits: [], after: [], beside: [] },
    ]);
  });
  // A line that only looks like a block's start further in, or not quite, is a row.
  it.each([["A2 | a > b |"], ["A2 | # x |"], ["#A2 | x |"], ["-A2 | x |"], ["1.A2 | x |"], ["####### A2 | x |"], ["1234567890. A2 | x |"], ["-- A2 | x |"], ["*** A2 | x |"], ["-x-x- | x |"]])("reads %j under a table as a row of it", (line) => {
    const read = readRegister(register("| Id | Disposition |", "| A1 | open |", line));
    expect([read.rows.map((row) => row.line), read.problems]).toEqual([[7, 8], []]);
  });
  // An HTML block opens only at `<` and a letter, `/`, `!` or `?`; a thematic break repeats one character.
  it("reads a line opening with `<` and a digit under a table as a row of it", () => {
    const read = readRegister(register("| Id | Disposition |", "| A1 | open |", "<5 | open |"));
    expect([read.rows.map((row) => [row.id, row.line]), read.problems]).toEqual([[["A1", 7], ["<5", 8]], []]);
  });
  it.each(["-*-", "*-*", "_ - _"])("reads %j under a table as a row of it, a mix being no thematic break", (line) => {
    expect(readRegister(register("| Id | Disposition |", "| A1 | open |", line)).problems).toEqual(["line 8: 1 cell, the header has 2"]);
  });
  it("ends a table at a thematic break of a CRLF register", () => {
    expect(readRegister(["| Id | Disposition |", "|---|---|", "| A1 | open |", "---", "Prose.", ""].join("\r\n")).problems).toEqual([]);
  });
  it("reads the first row under the separator without its leading pipe", () => {
    expect(readRegister(register("| Id | Disposition |", "A1 | open |")).rows.map((row) => [row.id, row.line])).toEqual([["A1", 7]]);
  });
  it("reads no line under a header with no separator as a row", () => {
    expect(readRegister(["# R", "", "| Id | Disposition |", "x", "|---|---|", "| A1 | open |", ""].join("\n")).problems).toEqual([
      "line 3: lines opening with a pipe that form no table",
      "line 5: lines opening with a pipe that form no table",
    ]);
  });
  // GFM reads a non-blank line directly under a table as one of its rows, its leading pipe left
  // out, unless the line opens another block; so the reader reads it too.
  it("reads a line under a table without its leading pipe as a row of it, as GFM does", () => {
    expect(readRegister(register("| Id | Disposition |", "| A1 | open |", "A2 | open |", "see the note"))).toEqual({
      rows: [
        { id: "A1", line: 7, owner: undefined, disposition: { kind: "open" }, commits: [], after: [], beside: [] },
        { id: "A2", line: 8, owner: undefined, disposition: { kind: "open" }, commits: [], after: [], beside: [] },
      ],
      problems: ["line 9: 1 cell, the header has 2"],
      skipped: [],
    });
  });
  it.each([["> a quote"], ["# A heading"], ["###### A heading"], ["#"], ["- a list"], ["-"], ["1. a list"], ["123456789. a list"], ["1."], ["2) a list"], ["***"], ["- - -"], ["_ _ _"], ["---"], ["<div>"], ["</div>"], ["<!-- x -->"], ["<?x?>"], ["```"], ["~~~"], ["   > indented quote"], [""], ["  "]])("ends a table at a line opening another block: %j", (line) => {
    expect(readRegister(register("| Id | Disposition |", "| A1 | open |", line)).problems).toEqual([]);
  });
  // A header that names the columns in other words is refused, never skipped as another table.
  it.each([
    ["| Source ids | Disposition proposed |", 'line 5: the header names Id or Disposition in other words (Source ids), not as the register\'s columns'],
    ["| Finding | Disposition proposed |", 'line 5: the header names Id or Disposition in other words (Disposition proposed), not as the register\'s columns'],
    ["| ID(s) | Dispositions |", 'line 5: the header names Id or Disposition in other words (ID(s)), not as the register\'s columns'],
  ])("refuses %j", (header, problem) => {
    expect(readRegister(register("| Id | Disposition |", "| A1 | open |", "", header, "|---|---|", "| x | y |")).problems).toEqual([problem.replace("line 5", "line 9")]);
  });
  // A second table names a finding, then its state: a count by state, its states in its first column, is none.
  it("skips a table that names neither column, in any words, and holds no state after its first column", () => {
    const read = readRegister(register("| Id | Disposition |", "| A1 | open |", "", "| Idea | Proposal | Provided |", "|---|---|---|", "| x | y | z |", "", "| Group | Impact |", "|---|---|", "| G01 | major |", "", "| Tally | Rows |", "|---|---|", "| open | 193 |"));
    expect([read.problems, read.skipped]).toEqual([[], [9, 13, 17]]);
  });
  // A second table of the same findings by state is a second record GitHub shows: refused while one of
  // its cells after the first holds a state not settled, naming the first such cell.
  it.each([
    [["| Group | State |", "| G01 | open |"], 11, "open"],
    [["| Group | Site |", "| G21 | not landed yet |"], 11, "not landed yet"],
    [["| Group | Note |", "| G14 | partly landed: a |"], 11, "partly landed: a"],
    [["| Group | Note |", "| G01 | Open: b |"], 11, "Open: b"],
    [["| Group | Note |", "| G01 | still open |"], 11, "still open"],
    [["| Group | Note |", "| G01 | pending |"], 11, "pending"],
    [["| Finding | State |", "| A9 | awaiting decision |"], 11, "awaiting decision"],
    [["| Group | Note |", '| G01 | "G01\'s fix" open |'], 11, '"G01\'s fix" open'],
    [["| Group | Note |", "| G01 | to do |"], 11, "to do"],
    [["| Group | Note |", "| G01 | waits: a choice |"], 11, "waits: a choice"],
    [["| Finding | Outcome |", "| A9 | deferred |"], 11, "deferred"],
    [["| Finding | Outcome |", "| A9 | unlanded |"], 11, "unlanded"],
    [["| Group | Note | More |", "| G01 | fine | open |"], 11, "open"],
    [["| Group | Note |", "| G01 | open |", "| G02 | fine |"], 11, "open"],
    [["| Group | Note |", "| G01 | fine |", "| G02 | open |"], 12, "open"],
  ])("refuses a table of states holding one not settled: %j", ([header, ...rows], at, cell) => {
    const width = String(header).split("|").length - 2;
    const read = readRegister(register("| Id | Disposition |", "| A1 | rejected: x |", "", String(header), `|${"---|".repeat(width)}`, ...rows));
    expect([read.problems, read.skipped]).toEqual([[`line 9: a table of states this tool does not read, line ${String(at)} not settled (${cell}); settle its findings in the register's Id and Disposition table`], []]);
  });
  // A second table whose every state is settled, whatever its header, is skipped and said so; a state's
  // words inside other words, or in a quoted subject, are none.
  it.each([
    ["| Group | State |", "| G01 | landed |"],
    ["| Group | Status |", "| G01 | done |"],
    ["| Ref | Decision |", "| G01 | x |"],
    ["| Group | State | Note |", "| G01 | x | y |"],
    ["| Group | Note |", "| G01 | reopened |"],
    ["| Probe | Note |", "| P1 | open-loop gain |"],
    ["| Probe | Note |", "| P2 | an open question, answered |"],
    ["| Axis | Note |", "| x | partly measured |"],
    ["| Group | Commit |", '| G03 | "fix(cache): open the file once" |'],
  ])("skips a table of states whose every state is settled: %s / %s", (header, row) => {
    const width = header.split("|").length - 2;
    const read = readRegister(register("| Id | Disposition |", "| A1 | rejected: x |", "", header, `|${"---|".repeat(width)}`, row));
    expect([read.problems, read.skipped]).toEqual([[], [9]]);
  });
  it("refuses a table with a Disposition column alone", () => {
    expect(readRegister(register("| Name | Disposition |", "| A1 | open |"))).toEqual({ rows: [], problems: ["line 5: the header names Disposition but no Id column"], skipped: [] });
  });
  it("refuses a lone line opening with a pipe", () => {
    expect(readRegister("| Id | Disposition |\n\nProse.\n")).toEqual({ rows: [], problems: ["line 1: lines opening with a pipe that form no table"], skipped: [] });
  });
  it.each([
    ["| Id | Dispositon |", "the header names Id but no Disposition column"],
    ["| Id | Disposition proposed |", "the header names Id but no Disposition column"],
    ["| Name | Disposition |", "the header names Disposition but no Id column"],
  ])("refuses a table headed %j beside a table read", (header, problem) => {
    const text = `${register("| Id | Disposition |", "| A1 | open |")}\n${header}\n|---|---|\n| A2 | open |\n`;
    expect(readRegister(text)).toEqual({ rows: [{ id: "A1", line: 7, owner: undefined, disposition: { kind: "open" }, commits: [], after: [], beside: [] }], problems: [`line 9: ${problem}`], skipped: [] });
  });
  it("refuses a table of an Id and a Disposition column without a row", () => {
    expect(readRegister(register("| Id | Disposition |"))).toEqual({ rows: [], problems: ["line 5: a table with no row"], skipped: [] });
  });
  it("refuses a register with no such table", () => {
    expect(readRegister(register("| Group | Impact |", "| A1 | major |"))).toEqual({ rows: [], problems: ["no table with an Id and a Disposition column"], skipped: [5] });
  });
  it("refuses a header naming a column twice", () => {
    expect(readRegister(register("| Id | Disposition | disposition |", "| A1 | open | open |")).problems).toEqual(["line 5: the header names Disposition twice"]);
    expect(readRegister(register("| Id | id | Disposition |", "| A1 | A1 | open |")).problems).toEqual(["line 5: the header names Id twice"]);
    expect(readRegister(register("| Id | Owner | owner | Disposition |", "| A1 | a | a | open |")).problems).toEqual(["line 5: the header names Owner twice"]);
  });
  it("refuses a row whose cells do not match the header", () => {
    expect(readRegister(register("| Id | Disposition |", "| A1 | open | extra |", "| A2 |"))).toEqual({
      rows: [],
      problems: ["line 7: 3 cells, the header has 2", "line 8: 1 cell, the header has 2"],
      skipped: [],
    });
  });
  it("refuses a row without an id", () => {
    expect(readRegister(register("| Id | Disposition |", "|  | open |"))).toEqual({ rows: [], problems: ["line 7: no id"], skipped: [] });
  });
  it("reads an id repeated on adjacent rows as the parts of one finding", () => {
    const text = ["| Id | Disposition |", "|---|---|", "| A1 | commit fix: one |", "| A1 | step #7 47 |", "| A1 | open |", "| A2 | open |"].join("\n");
    expect(readRegister(text)).toEqual({
      rows: [
        { id: "A1", line: 3, owner: undefined, disposition: { kind: "commit", subject: "fix: one" }, commits: [], after: [], beside: [] },
        { id: "A1", line: 4, owner: undefined, disposition: { kind: "step", card: 7, step: 47 }, commits: [], after: [], beside: [] },
        { id: "A1", line: 5, owner: undefined, disposition: { kind: "open" }, commits: [], after: [], beside: [] },
        { id: "A2", line: 6, owner: undefined, disposition: { kind: "open" }, commits: [], after: [], beside: [] },
      ],
      problems: [],
      skipped: [],
    });
  });
  it("refuses an id given again apart from its rows, in one table or across two, after a refused row too", () => {
    const text = ["| Id | Disposition |", "|---|---|", "| A1 | open |", "| A2 | open |", "| A1 | open |", "", "| Id | Disposition |", "|---|---|", "| A2 | open |", "| A3 |", "| A3 | open |", "| A3 | open |"].join("\n");
    expect(readRegister(text)).toEqual({
      rows: [
        { id: "A1", line: 3, owner: undefined, disposition: { kind: "open" }, commits: [], after: [], beside: [] },
        { id: "A2", line: 4, owner: undefined, disposition: { kind: "open" }, commits: [], after: [], beside: [] },
        { id: "A3", line: 11, owner: undefined, disposition: { kind: "open" }, commits: [], after: [], beside: [] },
        { id: "A3", line: 12, owner: undefined, disposition: { kind: "open" }, commits: [], after: [], beside: [] },
      ],
      problems: ["line 5: A1 already on line 3, apart from its rows", "line 9: A2 already on line 4, apart from its rows", "line 10: 1 cell, the header has 2"],
      skipped: [],
    });
  });
  it("keeps a disposition it cannot read, as written", () => {
    expect(readRegister(register("| Id | Disposition |", "| A1 | **applied** 3c3c3c3c3 |")).rows).toEqual([
      { id: "A1", line: 7, owner: undefined, disposition: { kind: "unread", text: "**applied** 3c3c3c3c3" }, commits: [], after: [], beside: [] },
    ]);
  });
});

/** A roster of one table, its rows given. */
function roster(header: string, ...rows: readonly string[]): string {
  return ["# Roster", "", "Prose.", "", header, "|---|---|---|", ...rows, ""].join("\n");
}

describe("readRoster", () => {
  it("bounds and escapes a long name inside its problem, the problem's own words kept whole", () => {
    expect(readRoster(roster("| Owner | State | Note |", `| ${"n".repeat(299)}\u001b | paused\u0007 | |`)).problems).toEqual([`line 7: ${"n".repeat(200)}'s state is paused\\u0007, not active or closed`]);
  });
  it("reads each owner's state, the other columns ignored", () => {
    const read = readRoster(roster("| Owner | State | Note |", "| dave | active | the second one |", "| bob | closed | |"));
    expect([[...read.owners], read.problems]).toEqual([
      [
        ["dave", "active"],
        ["bob", "closed"],
      ],
      [],
    ]);
  });
  it.each([
    [roster("| Name | State | Note |", "| a | active | |"), ["line 5: the roster's header opens with Owner and State"]],
    [roster("| State | Owner | Note |", "| active | a | |"), ["line 5: the roster's header opens with Owner and State"]],
    [roster("| owner | state | Note |", "| a | active | |"), ["line 5: the roster's header opens with Owner and State"]],
    [roster("| Owner | Status | Note |", "| a | active | |"), ["line 5: the roster's header opens with Owner and State"]],
    [roster("| Owner | State | Note |", "| a | Active | |"), ["line 7: a's state is Active, not active or closed"]],
    [roster("| Owner | State | Note |", "| a | paused | |"), ["line 7: a's state is paused, not active or closed"]],
    [roster("| Owner | State | Note |", "| a | active | |", "| a | closed | |"), ["line 8: a already on line 7"]],
    [roster("| Owner | State | Note |", "|  | active | |"), ["line 7: no owner name"]],
    [roster("| Owner | State | Note |", "| a |"), ["line 7: 1 cell, the header has 3"]],
    [roster("| Owner | State | Note |", "| a | active | |", "| b | active |"), ["line 8: 2 cells, the header has 3"]],
    [roster("| Owner | State | Note |", "| a | active | |", "| b | active"), ["line 8: 2 cells, the header has 3"]],
    [roster("| Owner | State | Note |", "| a | active | |", "a | closed | |"), ["line 8: a already on line 7"]],
    [roster("| Owner | State | Note |", "| a | active |  | x"), ["line 7: 4 cells, the header has 3: the last sits after the row's closing pipe, where GFM drops it"]],
    [`${roster("| Owner | State | Note |", "| a | active | |")}\n| b | active | |\n`, ["line 9: lines opening with a pipe that form no table"]],
    ["# Roster\n\nNo table.\n", ["no table"]],
    [`${roster("| Owner | State | Note |", "| a | active | |")}\n| Owner | State |\n|---|---|\n| b | active |\n`, ["line 9: a second table"]],
  ])("refuses %j", (text, problems) => {
    expect(readRoster(text)).toEqual({ owners: new Map(), problems });
  });
});
