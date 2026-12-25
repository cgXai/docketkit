import { describe, expect, it } from "vitest";
import { eventLine, eventsText, isArea, isDay, isFinding, isReview, isTime, readEvents, reviewOf, type Event } from "../src/store/events.ts";
import { presentRows, stateOf } from "../src/store/state.ts";

/** The review the events below belong to. */
const REVIEW = "2026-12-23-parser";

/** A row of the review, its fields replaced by `fields`. */
function part(fields: Readonly<Record<string, unknown>> = {}): Readonly<Record<string, unknown>> {
  return { id: "F1", line: 3, owner: "alice", disposition: { kind: "open" }, commits: [], after: [], beside: [], ...fields };
}

/** An event's line as the store writes it, typed out as JSON here rather than built by the writer. */
function line(fields: Readonly<Record<string, unknown>>): string {
  return JSON.stringify(fields);
}

/** The opening event of F1. */
const OPENED = line({ finding: `${REVIEW}/F1`, n: 1, time: "2026-12-23T10:00:00Z", kind: "row", parts: [part()] });

/** The problems of a file of these lines. */
function problems(...lines: readonly string[]): readonly string[] {
  return readEvents([...lines, ""].join("\n"), REVIEW).problems;
}

describe("names", () => {
  it.each([
    ["2026-12-23-parser", true],
    ["2026-12-23-a", true],
    [`2026-12-23-${"a".repeat(64)}`, true],
    [`2026-12-23-${"a".repeat(65)}`, false],
    ["2026-02-30-parser", false],
    ["2026-12-23-Parser", false],
    ["2026-12-23--parser", false],
    ["2026-12-23", false],
    ["x2026-12-23-parser", false],
    ["2026-12-23xparser", false],
    ["2026-12-23-parser\n", false],
  ])("reads %j as a review's name: %s", (name, is) => {
    expect(isReview(name)).toBe(is);
  });
  it.each([
    ["audio", true],
    ["a", true],
    ["build-cache-2", true],
    ["-a", false],
    ["Audio", false],
    ["", false],
    ["a/b", false],
    [`a${"b".repeat(64)}`, false],
    [`a${"b".repeat(63)}`, true],
  ])("reads %j as an area's name: %s", (name, is) => {
    expect(isArea(name)).toBe(is);
  });
  it.each([
    ["2026-12-23T10:00:00Z", true],
    ["0099-12-23T10:00:00Z", true],
    ["2026-12-23T24:00:00Z", false],
    ["2026-12-23T10:60:00Z", false],
    ["2026-02-30T10:00:00Z", false],
    ["2026-12-23T10:00:00", false],
    ["2026-12-23T10:00:00.000Z", false],
    ["2026-12-23 10:00:00Z", false],
    [" 2026-12-23T10:00:00Z", false],
    ["2026-12-23T10:00:00Zx", false],
  ])("reads %j as a time: %s", (time, is) => {
    expect(isTime(time)).toBe(is);
  });
  it("reads days of the calendar, a year below 100 as written", () => {
    expect([isDay("0001-01-01"), isDay("2024-02-29"), isDay("2026-02-29"), isDay("2026-13-01"), isDay("x2026-01-01"), isDay("2026-01-01x"), isDay("2026-1-01"), isDay("")]).toEqual([true, true, false, false, false, false, false, false]);
  });
  it("names a finding's review and tells a finding's id", () => {
    expect([reviewOf(`${REVIEW}/F1/2`), reviewOf(REVIEW), isFinding(`${REVIEW}/F1/2`), isFinding(REVIEW), isFinding(`${REVIEW}/`), isFinding("2026-13-01-x/F1"), isFinding("x/F1")]).toEqual([REVIEW, REVIEW, true, false, false, false, false]);
  });
});

describe("eventsText and readEvents", () => {
  it("refuses a line that is JSON but no event: null, a list, a text, a kind of no event", () => {
    expect(problems("null", "[]", '"x"', line({ finding: `${REVIEW}/F1`, n: 1, time: "2026-12-23T10:00:00Z", kind: "other" }))).toEqual([
      "line 1: not an event as this tool writes one",
      "line 2: not an event as this tool writes one",
      "line 3: not an event as this tool writes one",
      "line 4: not an event as this tool writes one",
    ]);
  });
  it("reads a review closed, reopened and closed again", () => {
    const own = (number: number, kind: string): string => line({ finding: REVIEW, n: number, time: "2026-12-23T10:00:00Z", kind });
    expect(readEvents([own(1, "closed"), own(2, "reopened"), own(3, "closed"), OPENED, ""].join("\n"), REVIEW).problems).toEqual([]);
  });
  it("gives no event at all of a file with a problem, the events before it included", () => {
    expect(readEvents(`${OPENED}\n{\n`, REVIEW)).toEqual({ events: [], problems: ["line 2: not an event as this tool writes one"] });
  });
  /** Every kind of event, out of order. */
  const events: readonly Event[] = [
    { finding: `${REVIEW}/F2`, n: 1, time: "2026-12-23T10:00:00Z", kind: "row", parts: [{ id: "F2", line: 4, owner: undefined, disposition: { kind: "step", card: 3, step: 4 }, commits: [], after: [], beside: [] }] },
    { finding: `${REVIEW}/F1`, n: 2, time: "2026-12-24T10:00:00Z", kind: "absent" },
    { finding: REVIEW, n: 1, time: "2026-12-24T11:00:00Z", kind: "closed" },
    { finding: `${REVIEW}/F1`, n: 1, time: "2026-12-23T10:00:00Z", kind: "row", parts: [{ id: "F1", line: 3, owner: "alice", disposition: { kind: "open" }, commits: [], after: [], beside: [] }] },
    { finding: `${REVIEW}/F2`, n: 2, time: "2026-12-24T10:00:00Z", kind: "same-as", of: "2026-11-02-parser/B7" },
    { finding: REVIEW, n: 2, time: "2026-12-25T11:00:00Z", kind: "reopened" },
  ];
  /** Those events' file, typed out. */
  const TEXT = [
    line({ finding: REVIEW, n: 1, time: "2026-12-24T11:00:00Z", kind: "closed" }),
    line({ finding: REVIEW, n: 2, time: "2026-12-25T11:00:00Z", kind: "reopened" }),
    OPENED,
    line({ finding: `${REVIEW}/F1`, n: 2, time: "2026-12-24T10:00:00Z", kind: "absent" }),
    line({ finding: `${REVIEW}/F2`, n: 1, time: "2026-12-23T10:00:00Z", kind: "row", parts: [part({ id: "F2", line: 4, owner: null, disposition: { kind: "step", card: 3, step: 4 } })] }),
    line({ finding: `${REVIEW}/F2`, n: 2, time: "2026-12-24T10:00:00Z", kind: "same-as", of: "2026-11-02-parser/B7" }),
    "",
  ].join("\n");
  it("writes each event in a fixed key order, sorted by finding then number", () => {
    expect(eventsText(events)).toBe(TEXT);
  });
  it("reads the file back as its events, in its order", () => {
    expect(readEvents(TEXT, REVIEW)).toEqual({ events: events.toSorted((one, other) => TEXT.indexOf(eventLine(one)) - TEXT.indexOf(eventLine(other))), problems: [] });
  });
  it("reads an empty file as no event", () => {
    expect(readEvents("", REVIEW)).toEqual({ events: [], problems: [] });
  });
  it("refuses a last line without its newline, and reads no event of a file with a problem", () => {
    expect(readEvents(OPENED, REVIEW)).toEqual({ events: [], problems: ["line 1: no newline at its end"] });
  });
  it("refuses a line that is not exactly as the store writes its event", () => {
    const spaced = OPENED.replace(',"n":1', ', "n":1');
    const reordered = line({ n: 1, finding: `${REVIEW}/F1`, time: "2026-12-23T10:00:00Z", kind: "absent" });
    expect(problems("{", "[]", spaced, reordered, line({ finding: `${REVIEW}/F1`, n: "1", time: "2026-12-23T10:00:00Z", kind: "absent" }), line({ finding: `${REVIEW}/F1`, n: 1, time: 1, kind: "absent" }), line({ finding: 1, n: 1, time: "t", kind: "absent" }), line({ finding: `${REVIEW}/F1`, n: 1, time: "2026-12-23T10:00:00Z", kind: "gone" }), line({ finding: `${REVIEW}/F1`, n: 1, time: "2026-12-23T10:00:00Z", kind: "row", parts: {} }), line({ finding: `${REVIEW}/F1`, n: 1, time: "2026-12-23T10:00:00Z", kind: "row", parts: [{ id: "F1" }] }), line({ finding: `${REVIEW}/F1`, n: 1, time: "2026-12-23T10:00:00Z", kind: "same-as", of: 3 }), line({ finding: `${REVIEW}/F1`, n: 1, time: "2026-12-23T10:00:00Z", kind: "absent", extra: 1 }))).toEqual(
      Array.from({ length: 12 }, (_unused, index) => `line ${String(index + 1)}: not an event as this tool writes one`),
    );
  });
  it("refuses a line not after the one before it, by finding then number", () => {
    const second = line({ finding: `${REVIEW}/F1`, n: 2, time: "2026-12-23T10:00:00Z", kind: "absent" });
    expect([problems(second, OPENED), problems(OPENED, OPENED), problems(line({ finding: `${REVIEW}/F2`, n: 1, time: "2026-12-23T10:00:00Z", kind: "row", parts: [part({ id: "F2" })] }), OPENED)]).toEqual([
      ["line 1: number 2, where its finding's next is 1"],
      ["line 2: not after the line before it, by finding then number"],
      ["line 2: not after the line before it, by finding then number"],
    ]);
  });
  it("refuses the review's own event after a finding's, so that its own events all come first", () => {
    const own = (number: number, kind: string): string => line({ finding: REVIEW, n: number, time: "2026-12-23T10:00:00Z", kind });
    expect(problems(own(1, "closed"), OPENED, own(2, "reopened"))).toEqual(["line 3: not after the line before it, by finding then number"]);
  });
  it("refuses a finding whose first event is not its rows", () => {
    const at = (kind: string, extra: Readonly<Record<string, unknown>> = {}): string => line({ finding: `${REVIEW}/F1`, n: 1, time: "2026-12-23T10:00:00Z", kind, ...extra });
    expect([problems(at("absent")), problems(at("same-as", { of: "2026-12-22-other/F9" }))]).toEqual([["line 1: its first event is its rows, not absent"], ["line 1: its first event is its rows, not same-as"]]);
  });
  it("refuses each event out of its place", () => {
    const at = ({ finding, n, kind, ...rest }: Readonly<Record<string, unknown>>): string => line({ finding, n, time: "2026-12-23T10:00:00Z", kind, ...rest });
    expect(
      [
        problems(at({ finding: "2026-12-22-other/F1", n: 1, kind: "absent" })),
        problems(at({ finding: REVIEW, n: 1, kind: "absent" })),
        problems(at({ finding: `${REVIEW}/F1`, n: 1, kind: "closed" })),
        problems(at({ finding: `${REVIEW}/`, n: 1, kind: "absent" })),
        problems(OPENED, at({ finding: `${REVIEW}/F1`, n: 3, kind: "absent" })),
        problems(line({ finding: `${REVIEW}/F1`, n: 1, time: "2026-12-23T25:00:00Z", kind: "absent" })),
        problems(OPENED, line({ finding: `${REVIEW}/F1`, n: 2, time: "2026-12-22T10:00:00Z", kind: "absent" })),
        problems(at({ finding: `${REVIEW}/F1`, n: 1, kind: "row", parts: [] })),
        problems(at({ finding: `${REVIEW}/F1`, n: 1, kind: "row", parts: [part({ id: "F2" })] })),
        problems(at({ finding: `${REVIEW}/F1`, n: 1, kind: "row", parts: [part({ line: 4 }), part({ line: 4 })] })),
        problems(OPENED, at({ finding: `${REVIEW}/F1`, n: 2, kind: "same-as", of: `${REVIEW}/F2` })),
        problems(OPENED, at({ finding: `${REVIEW}/F1`, n: 2, kind: "same-as", of: "nothing" })),
        problems(at({ finding: REVIEW, n: 1, kind: "closed" }), at({ finding: REVIEW, n: 2, kind: "closed" })),
        problems(at({ finding: REVIEW, n: 1, kind: "reopened" })),
        problems(OPENED, at({ finding: `${REVIEW}/F1`, n: 2, kind: "absent" }), at({ finding: `${REVIEW}/F1`, n: 3, kind: "absent" })),
      ].flat(),
    ).toEqual([
      "line 1: the finding 2026-12-22-other/F1 is not of the review 2026-12-23-parser",
      "line 1: the review's own events are closed and reopened, not absent",
      "line 1: closed is an event of the review's own, not of a finding",
      "line 1: the finding 2026-12-23-parser/ has no row id",
      "line 2: number 3, where its finding's next is 2",
      "line 1: the time 2026-12-23T25:00:00Z is not a second written YYYY-MM-DDTHH:MM:SSZ at or after its finding's last",
      "line 2: the time 2026-12-22T10:00:00Z is not a second written YYYY-MM-DDTHH:MM:SSZ at or after its finding's last",
      "line 1: its parts are not the finding's rows, in their order",
      "line 1: its parts are not the finding's rows, in their order",
      "line 1: its parts are not the finding's rows, in their order",
      "line 2: the link 2026-12-23-parser/F2 names no finding of another review",
      "line 2: the link nothing names no finding of another review",
      "line 2: closed again, never reopened",
      "line 1: reopened, never closed",
      "line 3: absent again",
    ]);
  });
  it("reads a finding's parts in their order, and a link to another review", () => {
    const parts = line({ finding: `${REVIEW}/F1`, n: 1, time: "2026-12-23T10:00:00Z", kind: "row", parts: [part(), part({ line: 4, disposition: { kind: "rejected", reason: "no" } })] });
    expect(problems(parts, line({ finding: `${REVIEW}/F1`, n: 2, time: "2026-12-23T10:00:00Z", kind: "same-as", of: "2026-12-22-other/F9" }))).toEqual([]);
  });
});

describe("stateOf", () => {
  it("leaves each finding at its last rows, absent or not, with its links and times, and the review closed or not", () => {
    const text = [
      line({ finding: REVIEW, n: 1, time: "2026-12-24T11:00:00Z", kind: "closed" }),
      OPENED,
      line({ finding: `${REVIEW}/F1`, n: 2, time: "2026-12-24T10:00:00Z", kind: "absent" }),
      line({ finding: `${REVIEW}/F1`, n: 3, time: "2026-12-24T12:00:00Z", kind: "same-as", of: "2026-11-02-parser/B7" }),
      line({ finding: `${REVIEW}/F2`, n: 1, time: "2026-12-23T10:00:00Z", kind: "row", parts: [part({ id: "F2", line: 5 })] }),
      line({ finding: `${REVIEW}/F2`, n: 2, time: "2026-12-23T11:00:00Z", kind: "row", parts: [part({ id: "F2", line: 4, owner: "bob" })] }),
      "",
    ].join("\n");
    const read = readEvents(text, REVIEW);
    expect(read.problems).toEqual([]);
    const state = stateOf(read.events);
    expect(state).toEqual({
      findings: [
        { finding: `${REVIEW}/F1`, parts: [{ id: "F1", line: 3, owner: "alice", disposition: { kind: "open" }, commits: [], after: [], beside: [] }], absent: true, sameAs: ["2026-11-02-parser/B7"], n: 3, opened: "2026-12-23T10:00:00Z", time: "2026-12-24T12:00:00Z" },
        { finding: `${REVIEW}/F2`, parts: [{ id: "F2", line: 4, owner: "bob", disposition: { kind: "open" }, commits: [], after: [], beside: [] }], absent: false, sameAs: [], n: 2, opened: "2026-12-23T10:00:00Z", time: "2026-12-23T11:00:00Z" },
      ],
      closed: true,
      n: 1,
      time: "2026-12-24T12:00:00Z",
    });
    expect(presentRows(state).map((row) => row.id)).toEqual(["F2"]);
  });
  it("orders the present rows by their line, a finding returned after being absent among them", () => {
    const text = [
      OPENED,
      line({ finding: `${REVIEW}/F1`, n: 2, time: "2026-12-24T10:00:00Z", kind: "absent" }),
      line({ finding: `${REVIEW}/F1`, n: 3, time: "2026-12-25T10:00:00Z", kind: "row", parts: [part({ line: 9 })] }),
      line({ finding: `${REVIEW}/F2`, n: 1, time: "2026-12-23T10:00:00Z", kind: "row", parts: [part({ id: "F2", line: 5 }), part({ id: "F2", line: 6 })] }),
      "",
    ].join("\n");
    const state = stateOf(readEvents(text, REVIEW).events);
    expect([presentRows(state).map((row) => `${row.id}:${String(row.line)}`), state.closed, state.n]).toEqual([["F2:5", "F2:6", "F1:9"], false, 0]);
  });
  it("leaves a review of no event empty", () => {
    expect(stateOf([])).toEqual({ findings: [], closed: false, n: 0, time: "" });
  });
  it("leaves a review reopened open, at its reopening's number", () => {
    const own = (number: number, kind: "closed" | "reopened"): Event => ({ finding: REVIEW, n: number, time: "2026-12-23T10:00:00Z", kind });
    expect([stateOf([own(1, "closed")]), stateOf([own(1, "closed"), own(2, "reopened")])].map((state) => [state.closed, state.n])).toEqual([
      [true, 1],
      [false, 2],
    ]);
  });
  it("starts a finding whose first event is not its rows with no rows, present", () => {
    const linked: Event = { finding: `${REVIEW}/F1`, n: 1, time: "2026-12-23T10:00:00Z", kind: "same-as", of: "2026-11-02-parser/B7" };
    expect(stateOf([linked]).findings).toStrictEqual([{ finding: `${REVIEW}/F1`, parts: [], absent: false, sameAs: ["2026-11-02-parser/B7"], n: 1, opened: "2026-12-23T10:00:00Z", time: "2026-12-23T10:00:00Z" }]);
  });
});
