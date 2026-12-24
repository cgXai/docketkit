import { describe, expect, it } from "vitest";
import { cautionOf } from "../src/registers/caution.ts";
import type { Row } from "../src/registers/read.ts";

/** A row landed by its disposition, with these cells after it and these in a commit column, all beside its disposition. */
function row(after: readonly string[], commits: readonly string[] = []): Row {
  return { id: "A1", line: 3, owner: undefined, disposition: { kind: "commit", subject: "fix: the rest of it" }, commits, after, beside: [...commits, ...after] };
}

/** The caution of a row alone in its register. */
function alone(one: Row): string | undefined {
  return cautionOf(one, [one]);
}

/** The caution naming `word` as a part in `cell`. */
function part(word: string, cell: string): string {
  return `names a part ("${word}" in "${cell}"); split it into rows`;
}

describe("cautionOf", () => {
  it.each([
    ["the parts a and b", "parts"],
    ["part c", "part"],
    ["partly", "partly"],
    ["partial", "partial"],
    ["partially", "partially"],
    ["the rest of it", "rest of"],
    ["half of it", "half"],
    ["the remainder", "remainder"],
    ["PART D", "PART"],
    ["defer the basis to #7 step 36", "defer"],
    ["deferred", "deferred"],
    ["b: done. a: to do", "b:"],
    ["a: done", "a:"],
    ["c, d: approved", "c, d:"],
    ["done; e: open", "e:"],
    ["done;b: open", "b:"],
  ])("reads %j as naming a part, saying its words and its cell", (cell, word) => {
    expect(alone(row(["x", cell]))).toBe(part(word, cell));
  });
  it("escapes and bounds the words and the cell it quotes", () => {
    const cell = `part \u001b${"x".repeat(100)}`;
    expect(alone(row([cell]))).toBe(part("part", `part \\u001b${"x".repeat(74)}`));
  });
  it.each([
    "not landed",
    "not yet landed",
    "not on main",
    "not merged",
    "not filed",
    "not yet filed",
    "never landed",
    "absent from main",
    "NOT LANDED",
    "not in main",
    "not on `main`",
    "did not land",
    "unlanded",
    "only on the branch",
    "hasn't landed",
    "has not landed",
    "isn't on main",
    "wasn't merged",
    "hasn't yet landed",
    "not on the main branch",
    "still to come with its code",
    "pending merge",
    "awaiting its landing",
    "pending the merge",
    "awaiting a merge",
    "awaiting carol's merge",
    "pending merges",
    "awaiting the train",
    "pending push",
    "unmerged",
    "reverted in abc123def",
    'the `"` escape, not landed, see "x"',
    'the `a"b` escape, not landed, see "x"',
  ])("reads %j as not landed", (cell) => {
    expect(alone(row([cell]))).toBe("its cells say not landed");
  });
  it("reads a commit column as well, and a part before a landing", () => {
    expect([alone(row([], ["not landed"])), alone(row(["not landed, part b"]))]).toEqual(["its cells say not landed", part("part", "not landed, part b")]);
  });
  // Every cell beside the disposition is read, left of it as well: the cells after it and the
  // commit column are only some of them.
  it("reads a cell left of the disposition as well", () => {
    const left: Row = { ...row([]), beside: ["approved, not landed"] };
    expect(alone(left)).toBe("its cells say not landed");
  });
  // What a cell quotes is another text's words (a step's title, a subject), never the row's own.
  it.each([['"Measure the size of each part of the module"'], ["\u201cnot landed, the rest of it\u201d"], ['see "a part", then "the rest of it"'], ['re"x"st'], ['re"x"st of it'], ['par`"x`t b'], ['the `a"b` escape, see "x"']])("reads nothing a cell quotes, nor joins the words around a quote: %j", (cell) => {
    expect(alone(row([cell]))).toBeUndefined();
  });
  // Beside a step, deferring is what the row says of the whole finding: no part.
  it("reads a deferral as a part beside a commit or a rejection, never beside a step", () => {
    const step: Row = { ...row(["deferred to #7 step 9"]), disposition: { kind: "step", card: 7, step: 9 } };
    const rejected: Row = { ...row(["deferred to #7 step 9"]), disposition: { kind: "rejected", reason: "held" } };
    expect([alone(step), alone(rejected), alone(row(["deferred to #7 step 9"]))]).toEqual([undefined, part("deferred", "deferred to #7 step 9"), part("deferred", "deferred to #7 step 9")]);
  });
  // A rejected finding has nothing to land: only a part, which a rejection of the whole would drop, is read.
  it("reads no landing in a rejected row's cells, and still reads a part", () => {
    const rejected = (cell: string): Row => ({ ...row([cell]), disposition: { kind: "rejected", reason: "held" } });
    expect([alone(rejected("a sentence absent from the tree")), alone(rejected("not filed")), alone(rejected("part b holds"))]).toEqual([undefined, undefined, part("part", "part b holds")]);
  });
  // An id split into rows shares the cells that describe the split: those are no part of one row,
  // a cell of its own still is, and a shared one still says when it has not landed.
  it("reads no part in a cell every row of its id's run shares, and still reads its own cells", () => {
    const first: Row = { ...row(["split: half x, half y", "x done"]), line: 3 };
    const second: Row = { ...row(["split: half x, half y", "y, part of it"]), line: 4, disposition: { kind: "rejected", reason: "y held" } };
    const other: Row = { ...row(["split: half x, half y"]), id: "A2", line: 5 };
    const rows = [first, second, other];
    const unlanded: Row = { ...row(["split: half x, not landed", "x"]), line: 6 };
    const twin: Row = { ...row(["split: half x, not landed", "y"]), line: 7 };
    expect([cautionOf(first, rows), cautionOf(second, rows), cautionOf(other, rows), cautionOf(unlanded, [unlanded, twin])]).toEqual([undefined, part("part", "y, part of it"), part("half", "split: half x, half y"), "its cells say not landed"]);
  });
  // Only a disposition that settles the row can be undone by its cells.
  it.each([{ kind: "open" }, { kind: "waits", what: "a choice" }, { kind: "unread", text: "fixed" }] as const)("reads no caution of a row %j, and reads one of a step or a rejection", (disposition) => {
    const step: Row = { ...row(["not landed"]), disposition: { kind: "step", card: 7, step: 9 } };
    const rejected: Row = { ...row(["part b"]), disposition: { kind: "rejected", reason: "held" } };
    expect([alone({ ...row(["not landed, part b"]), disposition }), alone(step), alone(rejected)]).toEqual([undefined, "its cells say not landed", part("part", "part b")]);
  });
  // The words must stand whole, and the disposition's own subject is never read.
  it.each([[["landed whole"]], [["apart", "rested", "halfway", "notlanded", "particle", "deferral", "applied: 3c3c3c3c3", "see item a, b", "x a: y", "the rest", "a path at rest", "the `Rest` model", "after the rest inside the block", "CONFIRMED (impact PENDING CHECK)", "awaiting review", "awaiting the trainee's word", "pending pushback"]], [[]]])("reads %j as settling nothing against the row", (after) => {
    expect(alone(row(after))).toBeUndefined();
  });
});
