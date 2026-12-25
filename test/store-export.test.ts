import { describe, expect, it } from "vitest";
import { cellsOf } from "../src/registers/read.ts";
import { registersCommand } from "../src/registers/command.ts";
import { csvField, exported, markdownCell, recordsOf, type FindingRecord } from "../src/store/export.ts";
import type { ReviewFile } from "../src/store/tree.ts";
import { fakeIo } from "./fake.ts";

/** Two records holding what each format must escape: a tab, a line break, a comma, a quote, a pipe, a backslash, a formula-like start, no owner. */
const RECORDS: readonly FindingRecord[] = [
  { finding: "2026-12-23-parser/F1", area: "parser", review: "2026-12-23-parser", line: 3, state: "open", owner: "alice", disposition: "open", reviewClosed: false, time: "2026-12-23T10:00:00Z", sameAs: [], cells: ["a, \"b\"", "=1+1"] },
  { finding: "2026-12-23-parser/F|2", area: "parser", review: "2026-12-23-parser", line: 4, state: "absent", owner: undefined, disposition: "rejected: x\ty\\", reviewClosed: true, time: "2026-12-24T10:00:00Z", sameAs: ["2026-11-02-parser/B7", "2026-11-03-parser/C1"], cells: ["line\nbreak"] },
];

describe("recordsOf", () => {
  /** A review's file holding one finding, its one row at `line`. */
  const file = (area: string, review: string, line: number): ReviewFile => ({
    area,
    review,
    path: `/s/findings/${area}/2026/${review}.jsonl`,
    events: [{ finding: `${review}/F1`, n: 1, time: "2026-12-23T10:00:00Z", kind: "row", parts: [{ id: "F1", line, owner: undefined, disposition: { kind: "open" }, commits: [], after: [], beside: [] }] }],
  });
  it("orders records by area, then review, whatever order the files come in", () => {
    const files = [file("parser", "2026-12-24-b", 1), file("audio", "2026-12-25-c", 2), file("parser", "2026-12-23-a", 3), file("audio", "2026-12-22-d", 4)];
    const order = (given: readonly ReviewFile[]): readonly string[] => recordsOf(given, { area: undefined, review: undefined, state: undefined, owner: undefined }).map((record) => `${record.area} ${record.review}`);
    const sorted = ["audio 2026-12-22-d", "audio 2026-12-25-c", "parser 2026-12-23-a", "parser 2026-12-24-b"];
    expect([order(files), order(files.toReversed())]).toEqual([sorted, sorted]);
  });
  it("orders a review's records by line, whatever order its findings come in", () => {
    const parts = (id: string, line: number): ReviewFile["events"][number] => ({ finding: `2026-12-23-a/${id}`, n: 1, time: "2026-12-23T10:00:00Z", kind: "row", parts: [{ id, line, owner: undefined, disposition: { kind: "open" }, commits: [], after: [], beside: [] }] });
    const given: ReviewFile = { area: "parser", review: "2026-12-23-a", path: "/s/findings/parser/2026/2026-12-23-a.jsonl", events: [parts("A1", 9), parts("B2", 4), parts("C3", 6)] };
    expect(recordsOf([given], { area: undefined, review: undefined, state: undefined, owner: undefined }).map((record) => record.line)).toEqual([4, 6, 9]);
  });
});

describe("exported", () => {
  it("writes JSON Lines, one object a line, its keys in a fixed order", () => {
    expect(exported(RECORDS, "jsonl")).toBe(
      [
        '{"finding":"2026-12-23-parser/F1","area":"parser","review":"2026-12-23-parser","line":3,"state":"open","owner":"alice","disposition":"open","review_closed":false,"time":"2026-12-23T10:00:00Z","same_as":[],"cells":["a, \\"b\\"","=1+1"]}',
        '{"finding":"2026-12-23-parser/F|2","area":"parser","review":"2026-12-23-parser","line":4,"state":"absent","owner":null,"disposition":"rejected: x\\ty\\\\","review_closed":true,"time":"2026-12-24T10:00:00Z","same_as":["2026-11-02-parser/B7","2026-11-03-parser/C1"],"cells":["line\\nbreak"]}',
        "",
      ].join("\n"),
    );
  });
  it("writes JSON that reads back as the JSON Lines' objects", () => {
    const lines = exported(RECORDS, "jsonl").trimEnd().split("\n").map((line): unknown => JSON.parse(line));
    expect([JSON.parse(exported(RECORDS, "json")), exported(RECORDS, "json").startsWith('[\n  {\n    "finding"'), exported(RECORDS, "json").endsWith("]\n"), exported([], "json")]).toEqual([lines, true, true, "[]\n"]);
  });
  it("writes TSV, every field shown and a list's items one line each, inside its field", () => {
    expect(exported(RECORDS, "tsv")).toBe(
      [
        "finding\tarea\treview\tline\tstate\towner\tdisposition\treview closed\ttime\tsame as\tcells",
        '2026-12-23-parser/F1\tparser\t2026-12-23-parser\t3\topen\talice\topen\t\t2026-12-23T10:00:00Z\t\ta, "b"\\u000a=1+1',
        "2026-12-23-parser/F|2\tparser\t2026-12-23-parser\t4\tabsent\t\trejected: x\\u0009y\\\\\tclosed\t2026-12-24T10:00:00Z\t2026-11-02-parser/B7\\u000a2026-11-03-parser/C1\tline\\u000abreak",
        "",
      ].join("\n"),
    );
  });
  it("writes CSV as RFC 4180 does, its lines ended by CRLF", () => {
    expect(exported(RECORDS, "csv")).toBe(
      [
        "finding,area,review,line,state,owner,disposition,review closed,time,same as,cells",
        '2026-12-23-parser/F1,parser,2026-12-23-parser,3,open,alice,open,,2026-12-23T10:00:00Z,,"a, ""b""\n=1+1"',
        '2026-12-23-parser/F|2,parser,2026-12-23-parser,4,absent,,rejected: x\ty\\,closed,2026-12-24T10:00:00Z,"2026-11-02-parser/B7\n2026-11-03-parser/C1","line\nbreak"',
        "",
      ].join("\r\n"),
    );
  });
  it("writes a GFM table whose every cell reads back as one cell, shown", () => {
    const text = exported(RECORDS, "markdown");
    expect(text).toBe(
      [
        "| finding | area | review | line | state | owner | disposition | review closed | time | same as | cells |",
        "|---|---|---|---|---|---|---|---|---|---|---|",
        '| 2026-12-23-parser/F1 | parser | 2026-12-23-parser | 3 | open | alice | open |  | 2026-12-23T10:00:00Z |  | a, "b"<br>=1+1 |',
        "| 2026-12-23-parser/F\\|2 | parser | 2026-12-23-parser | 4 | absent |  | rejected: x\\u0009y\\\\ | closed | 2026-12-24T10:00:00Z | 2026-11-02-parser/B7<br>2026-11-03-parser/C1 | line\\u000abreak |",
        "",
      ].join("\n"),
    );
    expect(text.split("\n").slice(2, 4).map((line) => cellsOf(line).length)).toEqual([11, 11]);
  });
  it("writes plain text, one line a record, every field shown", () => {
    expect(exported(RECORDS, "txt")).toBe(
      [
        "2026-12-23-parser/F1 (parser, line 3): open, alice: open; at 2026-12-23T10:00:00Z",
        "2026-12-23-parser/F|2 (parser, line 4): absent, no owner: rejected: x\\u0009y\\\\; same as 2026-11-02-parser/B7, 2026-11-03-parser/C1; review closed; at 2026-12-24T10:00:00Z",
        "",
      ].join("\n"),
    );
  });
  it("writes only the header of a format that has one when no record is selected", () => {
    expect([exported([], "jsonl"), exported([], "txt"), exported([], "tsv").split("\n").length, exported([], "csv").endsWith("cells\r\n"), exported([], "markdown").split("\n").length]).toEqual(["", "", 2, true, 3]);
  });
});

describe("the GFM table's lists", () => {
  it("escapes each item of a list once, joined by <br>", () => {
    const record: FindingRecord = { finding: "2026-12-23-parser/F1", area: "parser", review: "2026-12-23-parser", line: 3, state: "open", owner: "alice", disposition: "open", reviewClosed: false, time: "2026-12-23T10:00:00Z", sameAs: ["2026-11-02-parser/B|7", "2026-11-03-parser/C1"], cells: ["a|b"] };
    expect(exported([record], "markdown").split("\n")[2]).toBe("| 2026-12-23-parser/F1 | parser | 2026-12-23-parser | 3 | open | alice | open |  | 2026-12-23T10:00:00Z | 2026-11-02-parser/B\\|7<br>2026-11-03-parser/C1 | a\\|b |");
  });
});

describe("csvField and markdownCell", () => {
  it.each([
    ["plain", "plain"],
    ["", ""],
    [" lead", " lead"],
    ["a,b", '"a,b"'],
    ['say "hi"', '"say ""hi"""'],
    ["a\rb", '"a\rb"'],
    ["a\nb", '"a\nb"'],
    ["=SUM(A1)", "=SUM(A1)"],
  ])("writes %j as the CSV field %j", (text, field) => {
    expect(csvField(text)).toBe(field);
  });
  // The reader's own split is GFM's rule, a backslash before a pipe escaping it whatever precedes.
  it.each([["a|b"], ["a\\|b"], ["\\"], ["|"], ["a\nb"], ["x\u202ey"]])("writes %j as one cell that reads back as it is shown", (text) => {
    const cells = cellsOf(`| ${markdownCell(text)} | z |`);
    expect(cells.length).toBe(2);
    expect(cells[0]).toBe(markdownCell(text).replaceAll("\\|", "|"));
  });
});

describe("export", () => {
  /** A store of one finding. */
  const FILES = {
    "/s/docketkit-store.json": '{"format":"docketkit-store","version":1}\n',
    "/s/findings/parser/2026/2026-12-23-parser.jsonl": `${JSON.stringify({ finding: "2026-12-23-parser/F1", n: 1, time: "2026-12-23T10:00:00Z", kind: "row", parts: [{ id: "F1", line: 3, owner: "alice", disposition: { kind: "open" }, commits: [], after: ["x"], beside: ["x"] }] })}\n`,
  };
  /** An export's exit code, stdout and stderr. */
  function ran(args: readonly string[]): readonly [number, string, string] {
    const fake = fakeIo({}, FILES);
    return [registersCommand(fake.io, "/r/docketkit", args), fake.out(), fake.err()];
  }
  it("prints the store's findings in the format named, filtered as a query is", () => {
    expect([ran(["export", "--store", "/s", "--format", "txt"]), ran(["export", "--store", "/s", "--format", "jsonl", "--state", "absent"])]).toEqual([
      [0, "2026-12-23-parser/F1 (parser, line 3): open, alice: open; at 2026-12-23T10:00:00Z\n", ""],
      [0, "", ""],
    ]);
  });
  it("filters by area, review and owner", () => {
    const one = "2026-12-23-parser/F1 (parser, line 3): open, alice: open; at 2026-12-23T10:00:00Z\n";
    expect([
      ran(["export", "--store", "/s", "--format", "txt", "--area", "parser"]),
      ran(["export", "--store", "/s", "--format", "txt", "--area", "audio"]),
      ran(["export", "--store", "/s", "--format", "txt", "--review", "2026-12-23-parser"]),
      ran(["export", "--store", "/s", "--format", "txt", "--review", "2026-12-24-parser"]),
      ran(["export", "--store", "/s", "--format", "txt", "--owner", "alice"]),
      ran(["export", "--store", "/s", "--format", "txt", "--owner", "bob"]),
      ran(["export", "--store", "/s", "--format", "txt", "--state", "open"]),
    ]).toEqual([
      [0, one, ""],
      [0, "", ""],
      [0, one, ""],
      [0, "", ""],
      [0, one, ""],
      [0, "", ""],
      [0, one, ""],
    ]);
  });
  it("refuses a format it does not write, and no format", () => {
    expect([ran(["export", "--store", "/s", "--format", "yaml"]), ran(["export", "--store", "/s"]), ran(["export", "--store", "/t", "--format", "yaml"])]).toEqual([
      [2, "", "error: --format yaml is not one of jsonl, json, tsv, csv, markdown, txt (see: /r/docketkit --help)\n"],
      [2, "", "error: export takes --format <jsonl|json|tsv|csv|markdown|txt> (see: /r/docketkit --help)\n"],
      [1, "", "error: /t is not a store: no docketkit-store.json; record begins one\n"],
    ]);
  });
});
