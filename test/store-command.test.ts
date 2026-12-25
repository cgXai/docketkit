import { describe, expect, it } from "vitest";
import type { Unwritten } from "../src/io.ts";
import { registersCommand } from "../src/registers/command.ts";
import { readStore } from "../src/store/tree.ts";
import { fakeIo } from "./fake.ts";

/** The store's marker, typed out. */
const MARKER = '{"format":"docketkit-store","version":1}\n';

/** The review the tests record. */
const REVIEW = "2026-12-23-parser";

/** Where that review's file is, in the area `parser` of the store `/s`. */
const FILE = `/s/findings/parser/2026/${REVIEW}.jsonl`;

/** A register of these rows, under an `Id | Owner | Disposition` header. */
function register(...rows: readonly string[]): string {
  return ["| Id | Owner | Disposition |", "|---|---|---|", ...rows, ""].join("\n");
}

/** A roster with one active owner. */
const ROSTER = ["| Owner | State |", "|---|---|", "| alice | active |", ""].join("\n");

/** The history the checks read, as the fake answers it. */
const LOG = "git log --reverse --format=%cs%x09%s --end-of-options main";

/** A row as the store writes its part, its fields replaced by `fields`. */
function part(id: string, line: number, owner: string | null, disposition: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  return { id, line, owner, disposition, commits: [], after: [], beside: [] };
}

/** An event's line as the store writes it, typed out as JSON. */
function event(fields: Readonly<Record<string, unknown>>): string {
  return JSON.stringify(fields);
}

/** The world after a first record of three findings at 10:00. */
const FIRST = register("| F1 | alice | open |", "| F2 | alice | commit fix: one |", "| F3 | | rejected: no |");

/** The file that first record writes, typed out. */
const FIRST_FILE = [
  event({ finding: `${REVIEW}/F1`, n: 1, time: "2026-12-23T10:00:00Z", kind: "row", parts: [part("F1", 3, "alice", { kind: "open" })] }),
  event({ finding: `${REVIEW}/F2`, n: 1, time: "2026-12-23T10:00:00Z", kind: "row", parts: [part("F2", 4, "alice", { kind: "commit", subject: "fix: one" })] }),
  event({ finding: `${REVIEW}/F3`, n: 1, time: "2026-12-23T10:00:00Z", kind: "row", parts: [part("F3", 5, null, { kind: "rejected", reason: "no" })] }),
  "",
].join("\n");

/** A command's exit code, stdout and stderr, and the files after it. */
function ran(files: Readonly<Record<string, string>>, args: readonly string[], refusals: Readonly<Record<string, Unwritten>> = {}, answers: Readonly<Record<string, { readonly stdout: string }>> = {}): { readonly result: readonly [number, string, string]; readonly files: Readonly<Record<string, unknown>> } {
  const fake = fakeIo(answers, files, refusals);
  return { result: [registersCommand(fake.io, "/r/docketkit", args), fake.out(), fake.err()], files: fake.files() };
}

/** `record` of the register at `/r/REGISTER.md` into `/s`, at a time, with options. */
function recordArgs(time: string, ...options: readonly string[]): readonly string[] {
  return ["record", "--store", "/s", "--at", time, ...options, "parser", REVIEW, "/r/REGISTER.md"];
}

/** The store after the first record. */
const STORED = { "/s/docketkit-store.json": MARKER, [FILE]: FIRST_FILE };

describe("record", () => {
  it("begins a store in a directory missing, and writes one event per finding, sorted", () => {
    const { result, files } = ran({ "/r/REGISTER.md": FIRST }, recordArgs("2026-12-23T10:00:00Z"));
    expect(result).toEqual([0, `record: ${REVIEW}: 3 new, 0 changed, 0 absent\n`, ""]);
    expect([files["/s/docketkit-store.json"], files[FILE]]).toEqual([MARKER, FIRST_FILE]);
  });
  it("writes nothing when nothing changed", () => {
    // A write would be refused: none is made, neither the review's nor the marker's.
    const refusals = { [FILE]: { kind: "denied" }, "/s/docketkit-store.json": { kind: "denied" } } as const;
    const { result, files } = ran({ ...STORED, "/r/REGISTER.md": FIRST }, recordArgs("2026-12-24T10:00:00Z"), refusals);
    expect([result, files[FILE]]).toEqual([[0, `record: ${REVIEW}: 0 new, 0 changed, 0 absent\n`, ""], FIRST_FILE]);
  });
  it("begins no store that is begun: the marker is not written again", () => {
    const changed = register("| F1 | alice | open |", "| F2 | alice | commit fix: one |", "| F3 | | rejected: yes |");
    const { result } = ran({ ...STORED, "/r/REGISTER.md": changed }, recordArgs("2026-12-24T10:00:00Z"), { "/s/docketkit-store.json": { kind: "denied" } });
    expect(result).toEqual([0, `record: ${REVIEW}: 0 new, 1 changed, 0 absent\n`, ""]);
  });
  it("records at the second of the review's last event", () => {
    const changed = register("| F1 | alice | open |", "| F2 | alice | commit fix: one |", "| F3 | | rejected: yes |");
    expect(ran({ ...STORED, "/r/REGISTER.md": changed }, recordArgs("2026-12-23T10:00:00Z")).result).toEqual([0, `record: ${REVIEW}: 0 new, 1 changed, 0 absent\n`, ""]);
  });
  it("records into its own review's file, beside an earlier review of the area", () => {
    const earlier = `/s/findings/parser/2026/2026-11-02-parser.jsonl`;
    const held = `${event({ finding: "2026-11-02-parser/B7", n: 1, time: "2026-11-02T10:00:00Z", kind: "row", parts: [part("B7", 3, "bob", { kind: "open" })] })}\n`;
    const changed = register("| F1 | alice | open |", "| F2 | alice | commit fix: one |", "| F3 | | rejected: yes |");
    const { result, files } = ran({ ...STORED, [earlier]: held, "/r/REGISTER.md": changed }, recordArgs("2026-12-24T10:00:00Z"));
    expect([result, files[earlier], String(files[FILE]).split("\n").slice(0, 3)]).toEqual([[0, `record: ${REVIEW}: 0 new, 1 changed, 0 absent\n`, ""], held, FIRST_FILE.split("\n").slice(0, 3)]);
  });
  it("appends a changed finding's rows whole, a new one, and the one its register no longer holds as absent", () => {
    const next = register("| F1 | alice | commit fix: two |", "| F2 | alice | commit fix: one |", "| F4 | alice | open |");
    const { result, files } = ran({ ...STORED, "/r/REGISTER.md": next }, recordArgs("2026-12-24T10:00:00Z"));
    expect(result).toEqual([0, `record: ${REVIEW}: 1 new, 1 changed, 1 absent\n`, ""]);
    expect(files[FILE]).toBe(
      [
        event({ finding: `${REVIEW}/F1`, n: 1, time: "2026-12-23T10:00:00Z", kind: "row", parts: [part("F1", 3, "alice", { kind: "open" })] }),
        event({ finding: `${REVIEW}/F1`, n: 2, time: "2026-12-24T10:00:00Z", kind: "row", parts: [part("F1", 3, "alice", { kind: "commit", subject: "fix: two" })] }),
        event({ finding: `${REVIEW}/F2`, n: 1, time: "2026-12-23T10:00:00Z", kind: "row", parts: [part("F2", 4, "alice", { kind: "commit", subject: "fix: one" })] }),
        event({ finding: `${REVIEW}/F3`, n: 1, time: "2026-12-23T10:00:00Z", kind: "row", parts: [part("F3", 5, null, { kind: "rejected", reason: "no" })] }),
        event({ finding: `${REVIEW}/F3`, n: 2, time: "2026-12-24T10:00:00Z", kind: "absent" }),
        event({ finding: `${REVIEW}/F4`, n: 1, time: "2026-12-24T10:00:00Z", kind: "row", parts: [part("F4", 5, "alice", { kind: "open" })] }),
        "",
      ].join("\n"),
    );
  });
  it("records a finding's parts together, and a finding back after it was absent", () => {
    const parts = register("| F1 | alice | open |", "| F1 | alice | rejected: half |", "| F2 | alice | commit fix: one |");
    const stored = { ...STORED, [FILE]: `${FIRST_FILE}${event({ finding: `${REVIEW}/F3`, n: 2, time: "2026-12-23T11:00:00Z", kind: "absent" })}\n` };
    const { result, files } = ran({ ...stored, "/r/REGISTER.md": `${parts}| F3 | | rejected: no |\n` }, recordArgs("2026-12-24T10:00:00Z"));
    expect(result).toEqual([0, `record: ${REVIEW}: 0 new, 3 changed, 0 absent\n`, ""]);
    expect(String(files[FILE]).split("\n").filter((one) => one.includes('"time":"2026-12-24T10:00:00Z"'))).toEqual([
      event({ finding: `${REVIEW}/F1`, n: 2, time: "2026-12-24T10:00:00Z", kind: "row", parts: [part("F1", 3, "alice", { kind: "open" }), part("F1", 4, "alice", { kind: "rejected", reason: "half" })] }),
      event({ finding: `${REVIEW}/F2`, n: 2, time: "2026-12-24T10:00:00Z", kind: "row", parts: [part("F2", 5, "alice", { kind: "commit", subject: "fix: one" })] }),
      event({ finding: `${REVIEW}/F3`, n: 3, time: "2026-12-24T10:00:00Z", kind: "row", parts: [part("F3", 6, null, { kind: "rejected", reason: "no" })] }),
    ]);
  });
  // A file emptied or misread would make a review's findings absent: refused, unless said.
  it("refuses a read that makes more than half of the present findings absent, unless --accept-absent", () => {
    const one = register("| F1 | alice | open |");
    const refused = ran({ ...STORED, "/r/REGISTER.md": one }, recordArgs("2026-12-24T10:00:00Z"));
    expect([refused.result, refused.files[FILE]]).toEqual([[1, "", "error: 2 of the review's 3 findings would be absent: refused, as a file emptied or misread would do it; give --accept-absent if they were taken out (see: /r/docketkit --help)\n"], FIRST_FILE]);
    const accepted = ran({ ...STORED, "/r/REGISTER.md": one }, recordArgs("2026-12-24T10:00:00Z", "--accept-absent"));
    expect(accepted.result).toEqual([0, `record: ${REVIEW}: 0 new, 0 changed, 2 absent\n`, ""]);
    const half = ran({ ...STORED, "/r/REGISTER.md": register("| F1 | alice | open |", "| F2 | alice | commit fix: one |") }, recordArgs("2026-12-24T10:00:00Z"));
    expect(half.result).toEqual([0, `record: ${REVIEW}: 0 new, 0 changed, 1 absent\n`, ""]);
  });
  it("counts the half among the findings present only, not those absent already", () => {
    const gone = [event({ finding: `${REVIEW}/F2`, n: 2, time: "2026-12-23T11:00:00Z", kind: "absent" }), event({ finding: `${REVIEW}/F3`, n: 2, time: "2026-12-23T11:00:00Z", kind: "absent" })];
    const lines = FIRST_FILE.split("\n");
    const file = [lines[0], lines[1], gone[0], lines[2], gone[1], ""].join("\n");
    expect(ran({ ...STORED, [FILE]: file, "/r/REGISTER.md": register("| F9 | alice | open |") }, recordArgs("2026-12-24T10:00:00Z")).result).toEqual([
      1,
      "",
      "error: 1 of the review's 1 findings would be absent: refused, as a file emptied or misread would do it; give --accept-absent if they were taken out (see: /r/docketkit --help)\n",
    ]);
  });
  it("reads a rows file with --rows", () => {
    const rows = ran({ "/r/REGISTER.md": FIRST }, ["rows", "/r/REGISTER.md"]).result[1];
    const { result, files } = ran({ "/r/REGISTER.md": rows }, recordArgs("2026-12-23T10:00:00Z", "--rows"));
    expect([result, files[FILE]]).toEqual([[0, `record: ${REVIEW}: 3 new, 0 changed, 0 absent\n`, ""], FIRST_FILE]);
  });
  it("refuses a register with a problem, a time before the review's last event, and a review kept in another area", () => {
    expect([
      ran({ ...STORED, "/r/REGISTER.md": register("| F1 | alice |", "| F2 | bob |") }, recordArgs("2026-12-24T10:00:00Z")).result,
      ran({ ...STORED, "/r/REGISTER.md": FIRST }, recordArgs("2026-12-23T09:59:59Z")).result,
      ran({ ...STORED, "/r/REGISTER.md": FIRST }, ["record", "--store", "/s", "--at", "2026-12-24T10:00:00Z", "audio", REVIEW, "/r/REGISTER.md"]).result,
      ran({ "/r/x": "" }, recordArgs("2026-12-24T10:00:00Z")).result,
    ]).toEqual([
      [1, "/r/REGISTER.md: line 3: 2 cells, the header has 3\n/r/REGISTER.md: line 4: 2 cells, the header has 3\n", "error: 2 problem(s) in /r/REGISTER.md, listed above\n"],
      [1, "", "error: --at 2026-12-23T09:59:59Z is before the review's last event, at 2026-12-23T10:00:00Z\n"],
      [1, "", `error: the review ${REVIEW} is kept in the area parser, not audio\n`],
      [1, "", "error: cannot read /r/REGISTER.md: no such file\n"],
    ]);
  });
  it("refuses to begin a store in a directory that holds other files, and a store it cannot read", () => {
    expect([
      ran({ "/s/notes.txt": "x", "/r/REGISTER.md": FIRST }, recordArgs("2026-12-23T10:00:00Z")).result,
      ran({ "/s/docketkit-store.json": '{"format":"docketkit-store","version":2}\n', "/r/REGISTER.md": FIRST }, recordArgs("2026-12-23T10:00:00Z")).result,
    ]).toEqual([
      [1, "/s is not a store: its docketkit-store.json is no such file\n", "error: 1 problem(s) in the store /s, listed above\n"],
      [1, "/s is not a store: its docketkit-store.json is not this tool's, version 1\n", "error: 1 problem(s) in the store /s, listed above\n"],
    ]);
  });
  it("says a write the system refused, the marker's or the review's", () => {
    expect([
      ran({ "/r/REGISTER.md": FIRST }, recordArgs("2026-12-23T10:00:00Z"), { "/s/docketkit-store.json": { kind: "denied" } }).result,
      ran({ ...STORED, "/r/REGISTER.md": register("| F1 | alice | open |", "| F2 | alice | commit fix: one |", "| F3 | | rejected: yes |") }, recordArgs("2026-12-24T10:00:00Z"), { [FILE]: { kind: "failed", code: "ENOSPC" } }).result,
    ]).toEqual([
      [1, "", "error: cannot begin the store /s: permission denied\n"],
      [1, "", `error: cannot write ${FILE}: the system said ENOSPC\n`],
    ]);
    expect(ran({ "/r/REGISTER.md": FIRST }, recordArgs("2026-12-23T10:00:00Z"), { "/s/docketkit-store.json": { kind: "failed", code: "EROFS" } }).result).toEqual([1, "", "error: cannot begin the store /s: the system said EROFS\n"]);
  });
});

describe("the store's tree", () => {
  /** `query` of the store `/s` with these files. */
  function queried(files: Readonly<Record<string, string>>): readonly [number, string, string] {
    return ran(files, ["query", "--store", "/s"]).result;
  }
  it("refuses every entry that is not a part of a store, each named", () => {
    const result = queried({
      ...STORED,
      "/s/notes.txt": "x",
      "/s/findings/Audio/2026/2026-12-23-a.jsonl": "",
      "/s/findings/parser/26/2026-12-23-a.jsonl": "",
      "/s/findings/parser/x2026/2026-12-23-a.jsonl": "",
      "/s/findings/parser/20260/2026-12-23-a.jsonl": "",
      "/s/findings/parser/2026/2026-12-23-a.jsonx": "",
      "/s/findings/parser/2026/2025-12-23-a.jsonl": "",
      "/s/findings/parser/2026/2026-12-23-a.txt": "",
      [`${FILE}.tmp-12`]: "",
      "/s/findings/audio/2026/2026-12-23-parser.jsonl": "",
      "/s/findings/parser/2026/2026-12-24-x.jsonl": "{\n",
    });
    expect(result).toEqual([
      1,
      [
        "/s/notes.txt: not a part of a store",
        "/s/findings/Audio: not an area's name, lower-case letters, digits and hyphens",
        "/s/findings/parser/2026/2025-12-23-a.jsonl: not a review's file of 2026, YYYY-MM-DD-<name>.jsonl",
        "/s/findings/parser/2026/2026-12-23-a.jsonx: not a review's file of 2026, YYYY-MM-DD-<name>.jsonl",
        "/s/findings/parser/2026/2026-12-23-a.txt: not a review's file of 2026, YYYY-MM-DD-<name>.jsonl",
        "/s/findings/parser/2026/2026-12-23-parser.jsonl: the review 2026-12-23-parser is in the area audio too",
        "/s/findings/parser/2026/2026-12-23-parser.jsonl.tmp-12: not a review's file of 2026, YYYY-MM-DD-<name>.jsonl",
        "/s/findings/parser/2026/2026-12-24-x.jsonl: line 1: not an event as this tool writes one",
        "/s/findings/parser/20260: not a year",
        "/s/findings/parser/26: not a year",
        "/s/findings/parser/x2026: not a year",
        "",
      ].join("\n"),
      "error: 11 problem(s) in the store /s, listed above\n",
    ]);
  });
  it("refuses a store with no marker, a directory it cannot list, and a file it cannot read", () => {
    expect([queried({}), queried({ "/s/findings/parser/2026/x": "" })]).toEqual([
      [1, "", "error: /s is not a store: no docketkit-store.json; record begins one\n"],
      [1, "/s is not a store: its docketkit-store.json is no such file\n", "error: 1 problem(s) in the store /s, listed above\n"],
    ]);
    const fake = fakeIo({}, { ...STORED, "/s/findings/parser/2026/2026-12-24-x.jsonl": { kind: "denied" } });
    expect([registersCommand(fake.io, "/r/docketkit", ["query", "--store", "/s"]), fake.out()]).toEqual([1, "cannot read /s/findings/parser/2026/2026-12-24-x.jsonl: permission denied\n"]);
    const listed = fakeIo({}, { ...STORED, "/s/findings/x": "a file in an area's place" });
    expect([registersCommand(listed.io, "/r/docketkit", ["query", "--store", "/s"]), listed.out()]).toEqual([1, "cannot list /s/findings/x: not a directory\n"]);
  });
  it("refuses a store that is a file, one it may not list, and findings it cannot list", () => {
    const listing = (files: Readonly<Record<string, string | { readonly kind: "missing" } | { readonly kind: "denied" } | { readonly kind: "failed"; readonly code: string }>>): readonly [number, string, string] => {
      const fake = fakeIo({}, files);
      return [registersCommand(fake.io, "/r/docketkit", ["query", "--store", "/s"]), fake.out(), fake.err()];
    };
    expect([listing({ "/s": "a file" }), listing({ "/s": { kind: "denied" } }), listing({ ...STORED, "/s/findings": { kind: "failed", code: "EIO" } }), listing({ ...STORED, "/s/notes.txt": "x", "/s/findings": { kind: "denied" } }), listing({ ...STORED, "/s/findings": { kind: "missing" } }), listing({ "/s/docketkit-store.json": MARKER })]).toEqual([
      [1, "cannot list /s: not a directory\n", "error: 1 problem(s) in the store /s, listed above\n"],
      [1, "cannot list /s: permission denied\n", "error: 1 problem(s) in the store /s, listed above\n"],
      [1, "cannot list /s/findings: the system said EIO\n", "error: 1 problem(s) in the store /s, listed above\n"],
      [1, "/s/notes.txt: not a part of a store\ncannot list /s/findings: permission denied\n", "error: 2 problem(s) in the store /s, listed above\n"],
      [1, "cannot list /s/findings: no such file\n", "error: 1 problem(s) in the store /s, listed above\n"],
      [0, "finding\tarea\treview\tline\tstate\towner\tdisposition\treview closed\ttime\n", ""],
    ]);
  });
  it("refuses link, history and a stored review's status in a store not yet begun", () => {
    const none = "error: /s is not a store: no docketkit-store.json; record begins one\n";
    expect([
      ran({}, ["link", "--store", "/s", "--at", "2026-12-24T10:00:00Z", `${REVIEW}/F1`, "2026-11-02-parser/B7"]).result,
      ran({}, ["history", "--store", "/s", `${REVIEW}/F1`]).result,
      ran({ "/r/ROSTER.md": ROSTER }, ["status", "--store", "/s", REVIEW, "/r/ROSTER.md", "/c", "main"]).result,
    ]).toEqual([
      [1, "", none],
      [1, "", none],
      [1, "", none],
    ]);
  });
});

describe("link, history and query", () => {
  /** An earlier review's file, one finding. */
  const EARLIER = `/s/findings/parser/2026/2026-11-02-parser.jsonl`;
  /** The store with both reviews. */
  const BOTH = { ...STORED, [EARLIER]: `${event({ finding: "2026-11-02-parser/B7", n: 1, time: "2026-11-02T10:00:00Z", kind: "row", parts: [part("B7", 3, "bob", { kind: "open" })] })}\n` };
  /** `link` of F1 to B7 at a time. */
  const LINK = ["link", "--store", "/s", "--at", "2026-12-24T10:00:00Z", `${REVIEW}/F1`, "2026-11-02-parser/B7"];
  it("links a finding to one of an earlier review, once", () => {
    const { result, files } = ran(BOTH, LINK);
    expect(result).toEqual([0, `link: ${REVIEW}/F1 is the same as 2026-11-02-parser/B7\n`, ""]);
    const linked = event({ finding: `${REVIEW}/F1`, n: 2, time: "2026-12-24T10:00:00Z", kind: "same-as", of: "2026-11-02-parser/B7" });
    expect(String(files[FILE]).split("\n").slice(0, 2)).toEqual([FIRST_FILE.split("\n")[0], linked]);
    expect(ran({ ...BOTH, [FILE]: String(files[FILE]) }, LINK).result).toEqual([1, "", `error: ${REVIEW}/F1 is already linked to 2026-11-02-parser/B7\n`]);
  });
  it("says a link's write the system refused, leaving the file as it was", () => {
    const { result, files } = ran(BOTH, LINK, { [FILE]: { kind: "denied" } });
    expect([result, files[FILE]]).toEqual([[1, "", `error: cannot write ${FILE}: permission denied\n`], FIRST_FILE]);
  });
  it("prints a finding's events of one second in their numbers' order", () => {
    const file = [
      event({ finding: `${REVIEW}/F1`, n: 1, time: "2026-12-23T10:00:00Z", kind: "row", parts: [part("F1", 3, null, { kind: "open" })] }),
      event({ finding: `${REVIEW}/F1`, n: 2, time: "2026-12-23T10:00:00Z", kind: "absent" }),
      event({ finding: `${REVIEW}/F1`, n: 3, time: "2026-12-23T10:00:00Z", kind: "row", parts: [part("F1", 3, null, { kind: "open" })] }),
      "",
    ].join("\n");
    expect(ran({ ...STORED, [FILE]: file }, ["history", "--store", "/s", `${REVIEW}/F1`]).result).toEqual([
      0,
      ["n\ttime\tkind\twhat", "1\t2026-12-23T10:00:00Z\trow\tline 3 (no owner): open", "2\t2026-12-23T10:00:00Z\tabsent\t", "3\t2026-12-23T10:00:00Z\trow\tline 3 (no owner): open", ""].join("\n"),
      "",
    ]);
  });
  it("refuses a link to a later review, to a finding not in the store, and a finding's id out of form", () => {
    expect([
      ran(BOTH, ["link", "--store", "/s", "--at", "2026-12-24T10:00:00Z", "2026-11-02-parser/B7", `${REVIEW}/F1`]).result,
      ran(BOTH, ["link", "--store", "/s", "--at", "2026-12-24T10:00:00Z", `${REVIEW}/F1`, `${REVIEW}/F2`]).result,
      ran(BOTH, ["link", "--store", "/s", "--at", "2026-12-24T10:00:00Z", `${REVIEW}/F9`, "2026-11-02-parser/B7"]).result,
      ran(BOTH, ["link", "--store", "/s", "--at", "2026-12-24T10:00:00Z", `${REVIEW}/F1`, "2026-11-02-parser/B8"]).result,
      ran(BOTH, ["link", "--store", "/s", "--at", "2026-12-24T10:00:00Z", `${REVIEW}/F1`, "2026-10-01-none/B8"]).result,
      ran(BOTH, ["link", "--store", "/s", "--at", "2026-12-24T10:00:00Z", "F1", "2026-11-02-parser/B7"]).result,
      ran(BOTH, ["link", "--store", "/s", "--at", "2026-12-22T10:00:00Z", `${REVIEW}/F1`, "2026-11-02-parser/B7"]).result,
    ]).toEqual([
      [1, "", `error: ${REVIEW} is not a review earlier than 2026-11-02-parser: a link goes from a finding to one of an earlier review\n`],
      [1, "", `error: ${REVIEW} is not a review earlier than ${REVIEW}: a link goes from a finding to one of an earlier review\n`],
      [1, "", `error: no finding ${REVIEW}/F9 in the store\n`],
      [1, "", "error: no finding 2026-11-02-parser/B8 in the store\n"],
      [1, "", "error: no review 2026-10-01-none in the store\n"],
      [2, "", "error: F1 is not a finding's id, <review>/<row id> (see: /r/docketkit --help)\n"],
      [1, "", "error: --at 2026-12-22T10:00:00Z is before the review's last event, at 2026-12-23T10:00:00Z\n"],
    ]);
  });
  it("prints a finding's history and its review's own events, in time", () => {
    const file = [
      event({ finding: REVIEW, n: 1, time: "2026-12-24T10:00:00Z", kind: "closed" }),
      event({ finding: REVIEW, n: 2, time: "2026-12-25T10:00:00Z", kind: "reopened" }),
      event({ finding: `${REVIEW}/F1`, n: 1, time: "2026-12-23T10:00:00Z", kind: "row", parts: [part("F1", 3, null, { kind: "open" }), part("F1", 4, "alice", { kind: "unread", text: "" })] }),
      event({ finding: `${REVIEW}/F1`, n: 2, time: "2026-12-24T10:00:00Z", kind: "same-as", of: "2026-11-02-parser/B7" }),
      event({ finding: `${REVIEW}/F1`, n: 3, time: "2026-12-25T10:00:00Z", kind: "absent" }),
      event({ finding: `${REVIEW}/F2`, n: 1, time: "2026-12-23T10:00:00Z", kind: "row", parts: [part("F2", 5, "alice", { kind: "open" })] }),
      "",
    ].join("\n");
    expect(ran({ ...BOTH, [FILE]: file }, ["history", "--store", "/s", `${REVIEW}/F1`]).result).toEqual([
      0,
      [
        "n\ttime\tkind\twhat",
        "1\t2026-12-23T10:00:00Z\trow\tline 3 (no owner): open; line 4 alice: (empty)",
        "2\t2026-12-24T10:00:00Z\tsame-as\t2026-11-02-parser/B7",
        "review\t2026-12-24T10:00:00Z\tclosed\t",
        "3\t2026-12-25T10:00:00Z\tabsent\t",
        "review\t2026-12-25T10:00:00Z\treopened\t",
        "",
      ].join("\n"),
      "",
    ]);
    expect([ran(BOTH, ["history", "--store", "/s", `${REVIEW}/F9`]).result, ran(BOTH, ["history", "--store", "/s", "x"]).result]).toEqual([
      [1, "", `error: no finding ${REVIEW}/F9 in the store\n`],
      [2, "", "error: x is not a finding's id, <review>/<row id> (see: /r/docketkit --help)\n"],
    ]);
  });
  it("prints the findings' current state, filtered by area, review, state and owner", () => {
    const audio = `/s/findings/audio/2026/2026-12-01-mixer.jsonl`;
    const files = {
      ...BOTH,
      [audio]: [
        event({ finding: "2026-12-01-mixer", n: 1, time: "2026-12-03T10:00:00Z", kind: "closed" }),
        event({ finding: "2026-12-01-mixer/M1", n: 1, time: "2026-12-01T10:00:00Z", kind: "row", parts: [part("M1", 3, "alice", { kind: "waits", what: "a\tb" })] }),
        event({ finding: "2026-12-01-mixer/M2", n: 1, time: "2026-12-01T10:00:00Z", kind: "row", parts: [part("M2", 4, "bob", { kind: "open" })] }),
        event({ finding: "2026-12-01-mixer/M2", n: 2, time: "2026-12-02T10:00:00Z", kind: "absent" }),
        "",
      ].join("\n"),
    };
    const header = "finding\tarea\treview\tline\tstate\towner\tdisposition\treview closed\ttime";
    const query = (...filters: readonly string[]): readonly [number, string, string] => ran(files, ["query", "--store", "/s", ...filters]).result;
    expect(query()).toEqual([
      0,
      [
        header,
        "2026-12-01-mixer/M1\taudio\t2026-12-01-mixer\t3\twaits\talice\twaits: a\\u0009b\tclosed\t2026-12-01T10:00:00Z",
        "2026-12-01-mixer/M2\taudio\t2026-12-01-mixer\t4\tabsent\tbob\topen\tclosed\t2026-12-02T10:00:00Z",
        "2026-11-02-parser/B7\tparser\t2026-11-02-parser\t3\topen\tbob\topen\t\t2026-11-02T10:00:00Z",
        `${REVIEW}/F1\tparser\t${REVIEW}\t3\topen\talice\topen\t\t2026-12-23T10:00:00Z`,
        `${REVIEW}/F2\tparser\t${REVIEW}\t4\tcommit\talice\tcommit fix: one\t\t2026-12-23T10:00:00Z`,
        `${REVIEW}/F3\tparser\t${REVIEW}\t5\trejected\t\trejected: no\t\t2026-12-23T10:00:00Z`,
        "",
      ].join("\n"),
      "",
    ]);
    const ids = (...filters: readonly string[]): readonly string[] =>
      query(...filters)[1]
        .split("\n")
        .slice(1, -1)
        .map((line) => String(line.split("\t")[0]));
    expect([ids("--area", "audio"), ids("--review", REVIEW), ids("--state", "open"), ids("--state", "absent"), ids("--owner", "bob"), ids("--area", "parser", "--owner", "alice", "--state", "commit")]).toEqual([
      ["2026-12-01-mixer/M1", "2026-12-01-mixer/M2"],
      [`${REVIEW}/F1`, `${REVIEW}/F2`, `${REVIEW}/F3`],
      ["2026-11-02-parser/B7", `${REVIEW}/F1`],
      ["2026-12-01-mixer/M2"],
      ["2026-12-01-mixer/M2", "2026-11-02-parser/B7"],
      [`${REVIEW}/F2`],
    ]);
  });
});

describe("check, status and close on a stored review", () => {
  /** The checks' tail: the roster, then the checkout and its ref. */
  const TAIL = ["/r/ROSTER.md", "/c", "main"];
  // A stored review reads as its register did when recorded, but for the file each names and
  // for the hint of a row out of form, since normalise reads a Markdown register.
  it("reads a stored review as its register, for status, check and tsv", () => {
    const text = register("| F1 | alice | open |", "| F2 | alice | commit fix: one |", "| F3 | | fixed |", "| F4 | bob | waits: x |");
    const recorded = ran({ "/r/REGISTER.md": text }, recordArgs("2026-12-23T10:00:00Z")).files;
    const files = { ...recorded, "/r/REGISTER.md": text, "/r/ROSTER.md": ROSTER };
    for (const command of [["status"], ["check"], ["check", "--closed"], ["tsv", "run"]]) {
      const [name = "", ...rest] = command;
      const markdown = ran(files, [name, ...rest, "/r/REGISTER.md", ...TAIL], {}, { [LOG]: { stdout: "2026-12-01\tfix: one\n" } }).result;
      const stored = ran(files, [name, "--store", "/s", ...rest, REVIEW, ...TAIL], {}, { [LOG]: { stdout: "2026-12-01\tfix: one\n" } }).result;
      const same = (said: string): string => said.replaceAll("/r/docketkit normalise /r/REGISTER.md /c", "/r/docketkit --help").replaceAll("/r/REGISTER.md", FILE);
      expect(stored).toEqual([markdown[0], same(markdown[1]), same(markdown[2])]);
    }
  });
  it("closes a review only once check --closed passes on it, and a record that changes it reopens it", () => {
    const open = ran({ "/r/REGISTER.md": FIRST }, recordArgs("2026-12-23T10:00:00Z")).files;
    const close = ["close", "--store", "/s", "--at", "2026-12-24T10:00:00Z", REVIEW, ...TAIL];
    const refused = ran({ ...open, "/r/ROSTER.md": ROSTER }, close, {}, { [LOG]: { stdout: "2026-12-01\tfix: one\n" } });
    expect([refused.result, refused.files[FILE]]).toEqual([[1, "line 3 F1: open: still open\n", `error: 1 finding(s) not settled in ${FILE}, listed above\n`], FIRST_FILE]);
    const settled = register("| F1 | alice | rejected: done elsewhere |", "| F2 | alice | commit fix: one |", "| F3 | | rejected: no |");
    const recorded = ran({ ...open, "/r/REGISTER.md": settled }, recordArgs("2026-12-24T09:00:00Z")).files;
    const closed = ran({ ...recorded, "/r/ROSTER.md": ROSTER }, close, {}, { [LOG]: { stdout: "2026-12-01\tfix: one\n" } });
    expect(closed.result).toEqual([0, "check --closed: 3 finding(s), each landed, filed or rejected\nclose: 2026-12-23-parser closed\n", ""]);
    expect(String(closed.files[FILE]).split("\n")[0]).toBe(event({ finding: REVIEW, n: 1, time: "2026-12-24T10:00:00Z", kind: "closed" }));
    expect(ran({ ...closed.files, "/r/ROSTER.md": ROSTER }, close, {}, { [LOG]: { stdout: "2026-12-01\tfix: one\n" } }).result).toEqual([1, "check --closed: 3 finding(s), each landed, filed or rejected\n", "error: the review 2026-12-23-parser is closed already\n"]);
    const reopened = ran({ ...closed.files, "/r/REGISTER.md": FIRST }, recordArgs("2026-12-25T10:00:00Z"));
    expect([reopened.result, String(reopened.files[FILE]).split("\n").slice(0, 2)]).toEqual([
      [0, `record: ${REVIEW}: 0 new, 1 changed, 0 absent\n`, ""],
      [event({ finding: REVIEW, n: 1, time: "2026-12-24T10:00:00Z", kind: "closed" }), event({ finding: REVIEW, n: 2, time: "2026-12-25T10:00:00Z", kind: "reopened" })],
    ]);
  });
  it("says a close's write the system refused, leaving the review open", () => {
    const recorded = ran({ "/r/REGISTER.md": register("| F1 | alice | rejected: no |") }, recordArgs("2026-12-23T10:00:00Z")).files;
    const { result, files } = ran({ ...recorded, "/r/ROSTER.md": ROSTER }, ["close", "--store", "/s", "--at", "2026-12-24T10:00:00Z", REVIEW, ...TAIL], { [FILE]: { kind: "failed", code: "EIO" } });
    expect([result, files[FILE]]).toEqual([[1, "check --closed: 1 finding(s), each landed, filed or rejected\n", `error: cannot write ${FILE}: the system said EIO\n`], recorded[FILE]]);
  });
  it("closes nothing on a check of a stored review that passes", () => {
    const recorded = ran({ "/r/REGISTER.md": register("| F1 | alice | rejected: no |") }, recordArgs("2026-12-23T10:00:00Z")).files;
    const { result, files } = ran({ ...recorded, "/r/ROSTER.md": ROSTER }, ["check", "--store", "/s", "--closed", REVIEW, ...TAIL]);
    expect([result, files[FILE]]).toEqual([[0, "check --closed: 1 finding(s), each landed, filed or rejected\n", ""], recorded[FILE]]);
  });
  it("refuses close before the review's last event, and a review not in the store", () => {
    const open = { ...ran({ "/r/REGISTER.md": register("| F1 | alice | rejected: no |") }, recordArgs("2026-12-23T10:00:00Z")).files, "/r/ROSTER.md": ROSTER };
    expect([ran(open, ["close", "--store", "/s", "--at", "2026-12-22T10:00:00Z", REVIEW, ...TAIL]).result, ran(open, ["status", "--store", "/s", "2026-12-24-none", ...TAIL]).result]).toEqual([
      [1, "check --closed: 1 finding(s), each landed, filed or rejected\n", "error: --at 2026-12-22T10:00:00Z is before the review's last event, at 2026-12-23T10:00:00Z\n"],
      [1, "", "error: no review 2026-12-24-none in the store\n"],
    ]);
  });
});

describe("the store commands' usage", () => {
  it.each([
    [["record", "--at", "2026-12-23T10:00:00Z", "parser", REVIEW, "/r/REGISTER.md"], "record takes --store <dir>"],
    [["record", "--store", "/s", "parser", REVIEW, "/r/REGISTER.md"], "record takes --at <YYYY-MM-DDTHH:MM:SSZ>, the time it records, as `date -u +%FT%TZ` prints it"],
    [["record", "--store", "/s", "--store", "/t"], "--store given twice"],
    [["record", "--rows", "--rows"], "--rows given twice"],
    [["record", "--store"], "--store takes a value"],
    [["record", "--board", "/b"], "record takes no option --board"],
    [["record", "--store", "/s", "--at", "2026-12-23T10:00:00Z", "parser", REVIEW], "record takes 3 argument(s) after its options, not 2"],
    [["record", "--store", "s", "--at", "2026-12-23T10:00:00Z", "parser", REVIEW, "/r/REGISTER.md"], "s is not an absolute path"],
    [["record", "--store", "/s\u0007", "--at", "2026-12-23T10:00:00Z", "parser", REVIEW, "/r/REGISTER.md"], "/s\\u0007 holds a control, format or separator character"],
    [["record", "--store", "/s", "--at", "2026-12-23", "parser", REVIEW, "/r/REGISTER.md"], "--at 2026-12-23 is not a time YYYY-MM-DDTHH:MM:SSZ"],
    [["record", "--store", "/s", "--at", "2026-12-23T10:00:00Z", "Parser", REVIEW, "/r/REGISTER.md"], "Parser is not an area's name, lower-case letters, digits and hyphens"],
    [["record", "--store", "/s", "--at", "2026-12-23T10:00:00Z", "parser", "parser", "/r/REGISTER.md"], "parser is not a review's name, YYYY-MM-DD-<name>"],
    [["record", "--store", "/s", "--at", "2026-12-23T10:00:00Z", "parser", REVIEW, "REGISTER.md"], "REGISTER.md is not an absolute path"],
    [["query", "--store", "/s", "--area", "A"], "--area A is not an area's name, lower-case letters, digits and hyphens"],
    [["query", "--store", "/s", "--review", "x"], "--review x is not a review's name, YYYY-MM-DD-<name>"],
    [["query", "--store", "/s", "--state", "landed"], "--state landed is not one of open, commit, step, rejected, waits, unread, absent"],
    [["query", "--store", "/s", "x"], "query takes 0 argument(s) after its options, not 1"],
    [["history", "--store", "/s", "--at", "2026-12-23T10:00:00Z", "x"], "history takes no option --at"],
    [["link", "--rows", "--store", "/s", "--at", "2026-12-23T10:00:00Z", `${REVIEW}/F1`, "2026-11-02-parser/B7"], "link takes no option --rows"],
    [["query", "--accept-absent", "--store", "/s"], "query takes no option --accept-absent"],
    [["status", "--store", "/s", "--rows", REVIEW, "/r/ROSTER.md", "/c", "main"], "--rows and --store name two sources, give one"],
    [["close", "--store", "/s", REVIEW, "/r/ROSTER.md", "/c", "main"], "close takes --store <dir> and --at <YYYY-MM-DDTHH:MM:SSZ>"],
    [["close", "--at", "2026-12-23T10:00:00Z", REVIEW, "/r/ROSTER.md", "/c", "main"], "close takes --store <dir> and --at <YYYY-MM-DDTHH:MM:SSZ>"],
    [["check", "--store", "/s", "--at", "2026-12-23T10:00:00Z", REVIEW, "/r/ROSTER.md", "/c", "main"], "--at is close's"],
    [["close", "--store", "/s", "--at", "2026-12-23", REVIEW, "/r/ROSTER.md", "/c", "main"], "--at 2026-12-23 is not a time YYYY-MM-DDTHH:MM:SSZ"],
    [["check", "--store", "/s", "--at"], "--at takes a time YYYY-MM-DDTHH:MM:SSZ"],
    [["check", "--store"], "--store takes a directory"],
    [["check", "--store", "/s", "--store", "/s"], "--store given twice"],
    [["check", "--at", "x", "--at", "y"], "--at given twice"],
    [["status", "--store", "/s", "REGISTER", "/r/ROSTER.md", "/c", "main"], "REGISTER is not a review's name, YYYY-MM-DD-<name>"],
    [["status", "--store", "s", REVIEW, "/r/ROSTER.md", "/c", "main"], "s is not an absolute path"],
  ])("refuses %j: %s", (args, why) => {
    expect(ran({}, args).result).toEqual([2, "", `error: ${why} (see: /r/docketkit --help)\n`]);
  });
  it("refuses close with --closed, which it checks itself", () => {
    expect(ran({}, ["close", "--closed", "--store", "/s", "--at", "2026-12-23T10:00:00Z", REVIEW, "/r/ROSTER.md", "/c", "main"]).result).toEqual([2, "", "error: expected: status, check, tsv, normalise, rows, close, record, link, history or query, with its arguments (see: /r/docketkit --help)\n"]);
  });
});

describe("readStore", () => {
  it("reads an empty directory as a fresh store, and one holding a file as no store", () => {
    const fake = fakeIo({}, { "/t/x": "" });
    const io = { ...fake.io, list: (path: string) => (path === "/s" ? { kind: "names" as const, names: [] } : fake.io.list(path)) };
    expect([readStore(io, "/s"), readStore(io, "/t")]).toEqual([
      { kind: "fresh" },
      { kind: "refused", problems: ["/t is not a store: its docketkit-store.json is no such file"] },
    ]);
  });
});
