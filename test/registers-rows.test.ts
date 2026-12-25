import { describe, expect, it } from "vitest";
import { readRegister, type RegisterRead } from "../src/registers/read.ts";
import { readRows, rowJson, rowsText } from "../src/registers/rows.ts";

/** A register holding every kind of disposition, an owner left out, a commit column, a finding in two parts and a table skipped. */
const REGISTER = [
  "| Group | State |",
  "|---|---|",
  "| G1 | landed |",
  "",
  "| Id | Owner | Disposition | Commit | Note |",
  "|---|---|---|---|---|",
  "| F1 | alice | commit fix(parser): refuse a tab | 3c3c3c3c3 | a \\| b |",
  "| F2 | bob | open | | |",
  '| F3 | | step #12 4 "measure the cold start" | | filed |',
  "| F4 | alice | rejected: the old format is gone | | |",
  "| F5 | carol | waits: the vendor's answer | | |",
  "| F6 | alice | fixed | | |",
  "| F6 | alice | | | b: the rest |",
  "",
].join("\n");

/** The rows file of that register, as `rowsText` writes it: a fact typed out, not read from the code. */
const ROWS = [
  '{"format":"docketkit-rows","version":1,"skipped":[1]}',
  '{"id":"F1","line":7,"owner":"alice","disposition":{"kind":"commit","subject":"fix(parser): refuse a tab"},"commits":["3c3c3c3c3"],"after":["3c3c3c3c3","a | b"],"beside":["3c3c3c3c3","a | b"]}',
  '{"id":"F2","line":8,"owner":"bob","disposition":{"kind":"open"},"commits":[""],"after":["",""],"beside":["",""]}',
  '{"id":"F3","line":9,"owner":null,"disposition":{"kind":"step","card":12,"step":4,"quote":"measure the cold start"},"commits":[""],"after":["","filed"],"beside":["","filed"]}',
  '{"id":"F4","line":10,"owner":"alice","disposition":{"kind":"rejected","reason":"the old format is gone"},"commits":[""],"after":["",""],"beside":["",""]}',
  '{"id":"F5","line":11,"owner":"carol","disposition":{"kind":"waits","what":"the vendor\'s answer"},"commits":[""],"after":["",""],"beside":["",""]}',
  '{"id":"F6","line":12,"owner":"alice","disposition":{"kind":"unread","text":"fixed"},"commits":[""],"after":["",""],"beside":["",""]}',
  '{"id":"F6","line":13,"owner":"alice","disposition":{"kind":"unread","text":""},"commits":[""],"after":["","b: the rest"],"beside":["","b: the rest"]}',
  "",
].join("\n");

/** The header of a rows file, version 1, no table skipped. */
const HEADER = '{"format":"docketkit-rows","version":1,"skipped":[]}';

/** One row in canonical form, its fields replaced by `fields`. */
function row(fields: Readonly<Record<string, unknown>> = {}): string {
  return JSON.stringify({ id: "F1", line: 3, owner: "alice", disposition: { kind: "open" }, commits: [], after: [], beside: [], ...fields });
}

/** A rows file of these lines under the header. */
function rows(...lines: readonly string[]): string {
  return [HEADER, ...lines, ""].join("\n");
}

/** The problems of a rows file. */
function problems(text: string): readonly string[] {
  return readRows(text).problems;
}

describe("rowsText", () => {
  it("writes a register's rows, one JSON object a line in a fixed key order, under its header", () => {
    expect(rowsText(readRegister(REGISTER))).toBe(ROWS);
  });
  it("writes a register with no table skipped and no owner column", () => {
    const read = readRegister(["| Id | Disposition |", "|---|---|", "| A1 | open |", ""].join("\n"));
    expect(rowsText(read)).toBe(`${HEADER}\n{"id":"A1","line":3,"owner":null,"disposition":{"kind":"open"},"commits":[],"after":[],"beside":[]}\n`);
  });
});

describe("readRows", () => {
  // The reader-equivalence law's first half: the rows read back are the register's rows, exactly.
  it("reads back every row and skipped table a register's rows file holds", () => {
    const register = readRegister(REGISTER);
    expect(readRows(ROWS)).toEqual(register);
  });
  it.each([
    ["| Id | Disposition |\n|---|---|\n| A1 | step #1 1 |\n"],
    ["| Id | Owner | Disposition |\n|---|---|---|\n| A1 | x | commit a |\n| A1 | x | open |\n| A2 | | waits: b |\n"],
    ["| Commit | Disposition | Id |\n|---|---|---|\n| h | rejected: no | Z9 |\n\n| T | U |\n|---|---|\n| a | done |\n"],
    ['| Id | Disposition |\n|---|---|\n| A1 | step #123456 654321 "a b c" |\n| A2 | commit  two spaces |\n| A3 | (empty) |\n'],
  ])("reads back a register's rows as the register reads them, %#", (text) => {
    const register: RegisterRead = readRegister(text);
    expect(register.problems).toEqual([]);
    expect(readRows(rowsText(register))).toEqual(register);
  });

  it("refuses an empty file, a header alone, and a last line without its newline", () => {
    expect([problems(""), problems(`${HEADER}\n`), problems(`${HEADER}\n${row()}`)]).toEqual([["line 1: no header"], ["no row after the header"], ["line 2: no newline at its end"]]);
  });
  it("refuses a carriage return and an empty line, each on its line", () => {
    expect([problems(`${HEADER}\r\n${row()}\n`), problems(rows("", row()))]).toEqual([["line 1: a carriage return"], ["line 2: an empty line"]]);
  });
  it("refuses a header of another format, another version, other keys, or skipped lines out of order, and reads no row after it", () => {
    const refused = (header: string): readonly string[] => problems(`${header}\n${row()}\n`);
    expect([
      refused('{"format":"other","version":1,"skipped":[]}'),
      refused('{"format":"docketkit-rows","version":2,"skipped":[]}'),
      refused('{"format":"docketkit-rows","version":"1","skipped":[]}'),
      refused('{"format":"docketkit-rows","version":1}'),
      refused('{"format":"docketkit-rows","version":1,"skipped":[],"extra":0}'),
      refused('{"format":"docketkit-rows","version":1,"extra":[]}'),
      refused('{"format":"docketkit-rows","version":1,"skipped":[3,3]}'),
      refused('{"format":"docketkit-rows","version":1,"skipped":[5,2]}'),
      refused('{"format":"docketkit-rows","version":1,"skipped":[0]}'),
      refused('{"format":"docketkit-rows","version":1,"skipped":[1.5]}'),
      refused('{"format":"docketkit-rows","version":1,"skipped":"1"}'),
      refused("[1]"),
      refused("null"),
      refused("{"),
    ]).toEqual([
      ["line 1: not a rows file: its format is not docketkit-rows"],
      ["line 1: version 2, where this tool reads version 1"],
      ['line 1: version "1", where this tool reads version 1'],
      ["line 1: the header holds format, version and skipped, no other key"],
      ["line 1: the header holds format, version and skipped, no other key"],
      ["line 1: the header holds format, version and skipped, no other key"],
      ["line 1: skipped is not a list of lines from 1, increasing"],
      ["line 1: skipped is not a list of lines from 1, increasing"],
      ["line 1: skipped is not a list of lines from 1, increasing"],
      ["line 1: skipped is not a list of lines from 1, increasing"],
      ["line 1: skipped is not a list of lines from 1, increasing"],
      ["line 1: not an object"],
      ["line 1: not an object"],
      ["line 1: not JSON"],
    ]);
  });
  it("reads a header's skipped lines, each after the one before it", () => {
    const read = readRows(`{"format":"docketkit-rows","version":1,"skipped":[2,5]}\n${row()}\n`);
    expect(read).toStrictEqual({ rows: [{ id: "F1", line: 3, owner: "alice", disposition: { kind: "open" }, commits: [], after: [], beside: [] }], problems: [], skipped: [2, 5] });
  });
  it("gives no row and no skipped line with a file it refuses before its rows", () => {
    expect([readRows(""), readRows(`\n${row()}\n`), readRows(`{"format":"other","version":1,"skipped":[2]}\n${row()}\n`)]).toStrictEqual([
      { rows: [], problems: ["line 1: no header"], skipped: [] },
      { rows: [], problems: ["line 1: an empty line"], skipped: [] },
      { rows: [], problems: ["line 1: not a rows file: its format is not docketkit-rows"], skipped: [] },
    ]);
  });
  it("reads a last line without its newline too, and says each problem in the file's order", () => {
    expect([problems(`${HEADER}\n{`), problems(`${HEADER}\n{\n{`)]).toEqual([
      ["line 2: no newline at its end", "line 2: not JSON"],
      ["line 2: not JSON", "line 3: no newline at its end", "line 3: not JSON"],
    ]);
  });
  it("refuses a kind that is not a text, and a step's card that is not a number", () => {
    expect(problems(rows(row({ disposition: { kind: ["open"] } }), row({ line: 4, disposition: { kind: "step", card: "1", step: 2 } })))).toEqual([
      "line 2: the disposition is not an object with a kind open, commit, step, rejected, waits or unread",
      "line 3: the disposition step holds kind, card and step, numbers, and may hold quote, a text",
    ]);
  });
  it("reads and writes a step without a quote as holding no quote at all", () => {
    const step = { kind: "step", card: 1, step: 2 } as const;
    expect([readRows(rows(row({ disposition: step }))).rows[0]?.disposition, rowJson({ id: "F1", line: 3, owner: undefined, disposition: step, commits: [], after: [], beside: [] })["disposition"]]).toStrictEqual([step, step]);
  });
  it("refuses a row that is no JSON object, or holds a key too many or too few", () => {
    const noId = { line: 3, owner: "alice", disposition: { kind: "open" }, commits: [], after: [], beside: [] };
    expect(problems(rows("{", "[]", '"F1"', row({ extra: 1 }), JSON.stringify(noId), row({ line: 9 })))).toEqual([
      "line 2: not JSON",
      "line 3: not an object",
      "line 4: not an object",
      "line 5: unknown key extra",
      "line 6: no id",
    ]);
  });
  it("refuses each field of a row not of its type", () => {
    expect(
      problems(
        rows(
          row({ id: "" }),
          row({ id: 1, line: 4 }),
          row({ line: 0 }),
          row({ line: 5.5 }),
          row({ line: "6" }),
          row({ line: 7, owner: "" }),
          row({ line: 8, owner: 1 }),
          row({ line: 9, commits: [1] }),
          row({ line: 10, after: "a" }),
          row({ line: 11, beside: null }),
        ),
      ),
    ).toEqual([
      "line 2: id is not a text, not empty",
      "line 3: id is not a text, not empty",
      "line 4: line is not a whole number from 1",
      "line 5: line is not a whole number from 1",
      "line 6: line is not a whole number from 1",
      "line 7: owner is not null or a text, not empty",
      "line 8: owner is not null or a text, not empty",
      "line 9: commits is not a list of texts",
      "line 10: after is not a list of texts",
      "line 11: beside is not a list of texts",
    ]);
  });
  it("refuses a step given as text", () => {
    expect(problems(rows(row({ disposition: { kind: "step", card: 1, step: "1" }, line: 2 })))).toEqual([
      "line 2: the disposition step holds kind, card and step, numbers, and may hold quote, a text",
    ]);
  });
  it("refuses a disposition of no kind, or holding other fields than its kind's", () => {
    const disposed = (disposition: unknown, line: number): string => row({ disposition, line });
    expect(
      problems(
        rows(
          disposed("open", 3),
          disposed({ kind: "fixed" }, 4),
          disposed({ kind: "open", subject: "x" }, 5),
          disposed({ kind: "commit" }, 6),
          disposed({ kind: "commit", subject: 1 }, 7),
          disposed({ kind: "step", card: 1 }, 8),
          disposed({ kind: "step", card: "1", step: 1 }, 9),
          disposed({ kind: "step", card: 1, step: 1, quote: 2 }, 10),
          disposed({ kind: "rejected", what: "x" }, 11),
          disposed({ kind: "waits", reason: "x" }, 12),
          disposed({ kind: "unread" }, 13),
          disposed({ kind: "unread", text: "x", extra: "" }, 14),
        ),
      ),
    ).toEqual([
      "line 2: the disposition is not an object with a kind open, commit, step, rejected, waits or unread",
      "line 3: the disposition is not an object with a kind open, commit, step, rejected, waits or unread",
      "line 4: the disposition open holds kind alone",
      "line 5: the disposition commit holds kind and subject, a text",
      "line 6: the disposition commit holds kind and subject, a text",
      "line 7: the disposition step holds kind, card and step, numbers, and may hold quote, a text",
      "line 8: the disposition step holds kind, card and step, numbers, and may hold quote, a text",
      "line 9: the disposition step holds kind, card and step, numbers, and may hold quote, a text",
      "line 10: the disposition rejected holds kind and reason, a text",
      "line 11: the disposition waits holds kind and what, a text",
      "line 12: the disposition unread holds kind and text, a text",
      "line 13: the disposition unread holds kind and text, a text",
    ]);
  });
  // A register can only write what its forms read back: a disposition the forms would read
  // otherwise is refused, so that the rows say nothing the Markdown register could not.
  it("refuses a disposition no register can write as it is, and an unread text that is in a form", () => {
    const disposed = (disposition: unknown, line: number): string => row({ disposition, line });
    expect(
      problems(
        rows(
          disposed({ kind: "commit", subject: " a" }, 3),
          disposed({ kind: "commit", subject: "" }, 4),
          disposed({ kind: "step", card: 0, step: 1 }, 5),
          disposed({ kind: "step", card: 1, step: 1234567 }, 6),
          disposed({ kind: "step", card: 1.5, step: 1 }, 7),
          disposed({ kind: "step", card: 1, step: 1, quote: 'a "b"' }, 8),
          disposed({ kind: "step", card: 1, step: 1, quote: "" }, 9),
          disposed({ kind: "rejected", reason: "" }, 10),
          disposed({ kind: "waits", what: "\tx" }, 11),
          disposed({ kind: "unread", text: "open" }, 12),
          disposed({ kind: "unread", text: "commit a" }, 13),
          disposed({ kind: "step", card: 123456, step: 654321, quote: "a" }, 14),
        ),
      ),
    ).toEqual([
      "line 2: the disposition is not as a register writes it (commit  a)",
      "line 3: the disposition is not as a register writes it (commit )",
      "line 4: the disposition is not as a register writes it (step #0 1)",
      "line 5: the disposition is not as a register writes it (step #1 1234567)",
      "line 6: the disposition is not as a register writes it (step #1.5 1)",
      'line 7: the disposition is not as a register writes it (step #1 1 "a "b"")',
      'line 8: the disposition is not as a register writes it (step #1 1 "")',
      "line 9: the disposition is not as a register writes it (rejected: )",
      "line 10: the disposition is not as a register writes it (waits: \\u0009x)",
      "line 11: an unread disposition written in a form (open): write it as its kind",
      "line 12: an unread disposition written in a form (commit a): write it as its kind",
    ]);
  });
  it("refuses a row whose line is not after the row before it, and an id given again apart from its rows", () => {
    expect(problems(rows(row({ line: 5 }), row({ id: "F2", line: 5 }), row({ id: "F2", line: 4 }), row({ id: "F3", line: 6 }), row({ id: "F1", line: 7 }), row({ id: "F1", line: 8 })))).toEqual([
      "line 3: its line 5 is not after 5",
      "line 4: its line 4 is not after 5",
      "line 6: F1 already on line 2, apart from its rows",
      "line 7: F1 already on line 2, apart from its rows",
    ]);
  });
  it("quotes untrusted text bounded and escaped", () => {
    expect(problems(rows(row({ [`k\u001b${"x".repeat(300)}`]: 1 })))).toEqual([`line 2: unknown key k\\u001b${"x".repeat(198)}`]);
  });
  it("keeps the rows read beside the problems of others", () => {
    const read = readRows(rows(row(), "{"));
    expect([read.rows.map((one) => one.id), read.problems, read.skipped]).toEqual([["F1"], ["line 3: not JSON"], []]);
  });
});
