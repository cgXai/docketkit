import { describe, expect, it } from "vitest";
import { registersCommand } from "../src/registers/command.ts";
import { propose } from "../src/registers/normalise.ts";
import { parseDisposition, type Row } from "../src/registers/read.ts";
import { fakeIo } from "./fake.ts";

/** A row whose disposition cell is `text`, the cells right of it `after`, in no column that names a commit. */
function row(text: string, ...after: readonly string[]): Row {
  return { id: "A1", line: 1, owner: undefined, disposition: parseDisposition(text), commits: [], after, beside: after };
}

/** A row whose disposition cell is `text`, its columns that name a commit `commits`, the other cells right of it `after`. */
function cited(text: string, commits: readonly string[], ...after: readonly string[]): Row {
  return { id: "A1", line: 1, owner: undefined, disposition: parseDisposition(text), commits, after, beside: [...commits, ...after] };
}

/** Subjects of the hashes git resolves, as the fake history holds them. */
const SUBJECTS: Readonly<Record<string, string>> = { "3c3c3c3c3": "fix(core): one", "4d4d4d4d4": "fix(core): two", "1a1a1a1a1": "chore: version 1.2.3" };

/** The subject of a hash the fake history holds. */
function subjectOf(hash: string): string | undefined {
  return SUBJECTS[hash];
}

describe("propose", () => {
  it.each([
    [row("open"), { kind: "canonical" }],
    [row("commit fix(core): one"), { kind: "canonical" }],
    [row(""), { kind: "rewrite", to: "open" }],
    [row("rejected", "refuted, section 4"), { kind: "rewrite", to: "rejected: refuted, section 4" }],
    [row("**rejected**: the code holds it", "ignored"), { kind: "rewrite", to: "rejected: the code holds it" }],
    [row("rejected", "", "second"), { kind: "rewrite", to: "rejected: second" }],
    [row("rejected", "a", "b"), { kind: "rewrite", to: "rejected: a; b" }],
    [row("rejected", ""), { kind: "none", why: "gives no reason" }],
    [row("rejected(see) a: b"), { kind: "rewrite", to: "rejected: (see) a: b" }],
    [row("deferred", "#7 step 20, on main since 1.2.3"), { kind: "none", why: "names step #7 20; quote at least 3 of its words" }],
    [row("deferred to #7 step 22", "#7 step 22 again"), { kind: "none", why: "names step #7 22; quote at least 3 of its words" }],
    [row("deferred", "#7 step 20 and #7 step 21"), { kind: "none", why: "names 2 steps; the form holds one" }],
    [row("deferred", "later"), { kind: "none", why: "names no step" }],
    [row("deferred to #7 step 5", "see #7 step 9 for context"), { kind: "none", why: "names step #7 5; quote at least 3 of its words" }],
    [row("deferred", "see #7 step 9 for context"), { kind: "none", why: "names no step" }],
    [row("deferred", "after #7 step 9", "#7 step 5"), { kind: "none", why: "names step #7 5; quote at least 3 of its words" }],
    [row("deferred", " #7 step 5, its words"), { kind: "none", why: "names step #7 5; quote at least 3 of its words" }],
    [row("deferred", "#5 step 3"), { kind: "none", why: "names step #5 3; quote at least 3 of its words" }],
    [row("deferred to #7 step 3", "4"), { kind: "none", why: "names step #7 3; quote at least 3 of its words" }],
    [row("deferred", "#123456 step 654321"), { kind: "none", why: "names step #123456 654321; quote at least 3 of its words" }],
    [row("deferred", "#1234567 step 1"), { kind: "none", why: "names no step" }],
    [row("deferred", "#1 step 1234567"), { kind: "none", why: "names no step" }],
    // A step is proposed with the words quoted right after it, in the same cell, as check files it.
    [row('deferred to #7 step 22 "Measure the size of each part"'), { kind: "rewrite", to: 'step #7 22 "Measure the size of each part"' }],
    [row("deferred", '#7 step 5 \u201cthe words of it\u201d, its note'), { kind: "rewrite", to: 'step #7 5 "the words of it"' }],
    [row("deferred to #7 step 5", '"the words of it" is another text'), { kind: "none", why: "names step #7 5; quote at least 3 of its words" }],
    [row('deferred to #7 step 5, see #7 step 5 "the words of it"'), { kind: "rewrite", to: 'step #7 5 "the words of it"' }],
    [row('deferred to #7 step 5 "  ", then #7 step 5 "the words of it"'), { kind: "rewrite", to: 'step #7 5 "the words of it"' }],
    [row('deferred to #7 step 5 "  the words of it "'), { kind: "rewrite", to: 'step #7 5 "the words of it"' }],
    [row('deferred to #7 step 5"the words of it"'), { kind: "rewrite", to: 'step #7 5 "the words of it"' }],
    [row('deferred to #7 step 5 "the   words\tof it"'), { kind: "rewrite", to: 'step #7 5 "the words of it"' }],
    [row('deferred to #7 step 5 "three words here"'), { kind: "rewrite", to: 'step #7 5 "three words here"' }],
    [row('deferred to #7 step 5 "two words"'), { kind: "none", why: "names step #7 5; quote at least 3 of its words" }],
    [row('deferred to #7 step 5 "  two   words "'), { kind: "none", why: "names step #7 5; quote at least 3 of its words" }],
    [row('deferred to #7 step 5 \u201cthe "x" of it\u201d'), { kind: "none", why: "names step #7 5; quote at least 3 of its words" }],
    [cited("applied", ["3c3c3c3c3 (note 11)"]), { kind: "none", why: "holds more than its keyword and one commit; a person writes it" }],
    [cited("applied", ["3c3c3c3c3."]), { kind: "rewrite", to: "commit fix(core): one" }],
    [cited("applied", ["  3c3c3c3c3 "]), { kind: "rewrite", to: "commit fix(core): one" }],
    [cited("applied", ["b: 5e5e5e5e5"]), { kind: "none", why: "names a part; split it into rows" }],
    [cited("applied", ["3c3c3c3c3 only a"]), { kind: "none", why: "holds more than its keyword and one commit; a person writes it" }],
    [cited("applied", ["\"fix(core): one\""]), { kind: "rewrite", to: "commit fix(core): one" }],
    [cited("applied", ["", "3c3c3c3c3"]), { kind: "rewrite", to: "commit fix(core): one" }],
    [row("applied.", "3c3c3c3c3"), { kind: "none", why: "names no commit git resolves" }],
    // A hash git does not resolve stops the proposal, alone or beside one it resolves: half a fix never counts.
    [row("applied 0000000aa"), { kind: "none", why: "names a commit git does not resolve" }],
    [row("approved 0000000aa"), { kind: "none", why: "names a commit git does not resolve" }],
    [cited("applied", ["3c3c3c3c3", "0000000aa"]), { kind: "none", why: "names a commit git does not resolve" }],
    [cited("applied", ["3c3c3c3c3", "0000000AA"]), { kind: "none", why: "names a commit git does not resolve" }],
    [cited("applied", ["0000000aa", "3c3c3c3c3"]), { kind: "none", why: "names a commit git does not resolve" }],
    [row("applied: 3c3c3c3c3."), { kind: "rewrite", to: "commit fix(core): one" }],
    [row("applied 3c3c3c3c3 x"), { kind: "none", why: "holds more than its keyword and one commit; a person writes it" }],
    [row("applied x 3c3c3c3c3"), { kind: "none", why: "holds more than its keyword and one commit; a person writes it" }],
    [cited("applied", ["x3c3c3c3c3"]), { kind: "none", why: "holds more than its keyword and one commit; a person writes it" }],
    [cited("applied", ["3c3c3c3c3 "], "never landed"), { kind: "rewrite", to: "open" }],
    [cited("applied", ["3c3c3c3c3"], "b: done. a: deferred"), { kind: "none", why: "names a part; split it into rows" }],
    [cited("applied", ["3c3c3c3c3"], "deferred to #7 step 9"), { kind: "none", why: "names a part; split it into rows" }],
    [cited("approved", ["3c3c3c3c3"], "not on `main`"), { kind: "rewrite", to: "open" }],
    [row("applied", "3c3c3c3c3 (note 11)"), { kind: "none", why: "names no commit git resolves" }],
    [cited("applied", ["3c3c3c3c3"], "verified at 4d4d4d4d4"), { kind: "rewrite", to: "commit fix(core): one" }],
    [cited("applied", [], '"fix(core): one" is where it was seen'), { kind: "none", why: "names no commit git resolves" }],
    [row("fixed 3c3c3c3c3"), { kind: "rewrite", to: "commit fix(core): one" }],
    [cited("landed", ["3c3c3c3c3, 3c3c3c3c3"]), { kind: "none", why: "holds more than its keyword and one commit; a person writes it" }],
    [row('**applied** (see the note): "test(parser): compare a start exactly", on a branch'), { kind: "none", why: "holds more than its keyword and one commit; a person writes it" }],
    [row('**applied**: "test(parser): compare a start exactly"'), { kind: "rewrite", to: "commit test(parser): compare a start exactly" }],
    [row('applied: "feat(cli)!: give each mode its keyword"'), { kind: "rewrite", to: "commit feat(cli)!: give each mode its keyword" }],
    [row('applied: "docs: say it"'), { kind: "rewrite", to: "commit docs: say it" }],
    [cited("applied", ["4d4d4d4d4, 3c3c3c3c3 (A2, A3)"]), { kind: "none", why: "holds more than its keyword and one commit; a person writes it" }],
    [cited("applied", ["4d4d4d4d4", "3c3c3c3c3"]), { kind: "none", why: "names 2 commits; the form holds one" }],
    [row('applied "fix(core): one" and 4d4d4d4d4'), { kind: "none", why: "holds more than its keyword and one commit; a person writes it" }],
    [row('applied "fix(core): two" and abcdef0'), { kind: "none", why: "holds more than its keyword and one commit; a person writes it" }],
    [cited("applied", ["abcdef0 (not a commit), 1234567 (a number)"]), { kind: "none", why: "holds more than its keyword and one commit; a person writes it" }],
    [cited("applied", ["abcdef0"]), { kind: "none", why: "names a commit git does not resolve" }],
    [row('applied "Not a subject" "fix no colon"'), { kind: "none", why: "holds more than its keyword and one commit; a person writes it" }],
    [row("approved"), { kind: "rewrite", to: "open" }],
    [cited("approved", ["3c3c3c3c3"]), { kind: "rewrite", to: "commit fix(core): one" }],
    [row("approved", "3c3c3c3c3"), { kind: "rewrite", to: "open" }],
    [cited("approved", ["3c3c3c3c3, 4d4d4d4d4"]), { kind: "none", why: "holds more than its keyword and one commit; a person writes it" }],
    [row("approved, not landed", "note 19; absent from main at 1a1a1a1a1 (1.2.3)"), { kind: "rewrite", to: "open" }],
    [row("approved, notlanded", "1a1a1a1a1"), { kind: "none", why: "holds more than its keyword and one commit; a person writes it" }],
    [cited("approved, notlanded", ["1a1a1a1a1"]), { kind: "none", why: "holds more than its keyword and one commit; a person writes it" }],
    [row("approved", "absent from main at 1a1a1a1a1"), { kind: "rewrite", to: "open" }],
    [cited("approved", ["1a1a1a1a1"], "absent from main"), { kind: "rewrite", to: "open" }],
    [cited("Approved, Not landed", ["1a1a1a1a1"]), { kind: "rewrite", to: "open" }],
    [cited("approved", ["1a1a1a1a1"], "not yet landed"), { kind: "rewrite", to: "open" }],
    [cited("approved", ["1a1a1a1a1"], "not on main"), { kind: "rewrite", to: "open" }],
    [cited("approved", ["1a1a1a1a1"], "not merged"), { kind: "rewrite", to: "open" }],
    [cited("applied", ["1a1a1a1a1"], "not landed"), { kind: "rewrite", to: "open" }],
    [row("part applied", "b: 5e5e5e5e5"), { kind: "none", why: "names a part; split it into rows" }],
    [cited("applied in part", ["3c3c3c3c3"]), { kind: "none", why: "names a part; split it into rows" }],
    [row("rejected in part: Windows"), { kind: "none", why: "names a part; split it into rows" }],
    [row("deferred in part to #7 step 5"), { kind: "none", why: "names a part; split it into rows" }],
    [cited("fixed", ["3c3c3c3c3"], "the rest of it stays open"), { kind: "none", why: "names a part; split it into rows" }],
    [cited("landed", ["3c3c3c3c3"], "half of it"), { kind: "none", why: "names a part; split it into rows" }],
    [cited("applied", ["3c3c3c3c3"], "Parts a and b"), { kind: "none", why: "names a part; split it into rows" }],
    [cited("applied", ["3c3c3c3c3"], "a partial fix"), { kind: "none", why: "names a part; split it into rows" }],
    [cited("applied", ["3c3c3c3c3"], "the departure"), { kind: "rewrite", to: "commit fix(core): one" }],
    [row("**Approved**"), { kind: "rewrite", to: "open" }],
    [row("`approved`"), { kind: "none", why: "not a disposition it proposes for" }],
  ])("proposes for %j", (given, proposal) => {
    expect(propose(given, subjectOf)).toEqual(proposal);
  });
  it("asks git only for the hash a good form names, never one of a cell of prose", () => {
    const asked: string[] = [];
    const ask = (hash: string): undefined => {
      asked.push(hash);
      return undefined;
    };
    propose(cited("applied", ["abcdef0 1234567 3c3c3c3c3x deadbee"], "cafebabe"), ask);
    propose(cited("applied", ["deadbee"], "cafebabe"), ask);
    expect(asked).toEqual(["deadbee"]);
  });
});

/** A register of these rows, under an `Id | Disposition | Commit` header. */
function register(...rows: readonly string[]): string {
  return ["| Id | Disposition | Commit |", "|---|---|---|", ...rows, ""].join("\n");
}

/** What git answers when asked for the subject of `hash`. */
function shown(hash: string): string {
  return `git show -s --format=%s --end-of-options ${hash}^{commit}`;
}

describe("registersCommand normalise", () => {
  it("prints a proposal for each row not in its form, and writes nothing", () => {
    const fake = fakeIo(
      { [shown("3c3c3c3c3")]: { stdout: "fix(core): one\n" }, [shown("abcdef0")]: { status: 128, stderr: "fatal: bad\n" } },
      { "/r/REGISTER.md": register("| A1 | open |  |", "| A2 | applied | 3c3c3c3c3 |", "| A3 |  |  |", "| A4 | applied | abcdef0 |", "| A\u001b5 | x\u0007 |  |") },
    );
    expect([registersCommand(fake.io, "/r/docketkit", ["normalise", "/r/REGISTER.md", "/c"]), fake.out(), fake.err(), fake.lines()]).toEqual([
      0,
      [
        "in its form 1, proposed 2, left 2",
        "line 4 A2: applied -> commit fix(core): one",
        "line 5 A3: (empty) -> open",
        "line 6 A4: applied: no proposal, names a commit git does not resolve",
        "line 7 A\\u001b5: x\\u0007: no proposal, not a disposition it proposes for",
        "",
      ].join("\n"),
      "",
      ["git rev-parse --git-dir", shown("3c3c3c3c3"), shown("abcdef0")],
    ]);
  });
  it.each([
    ["fatal: not a git repository (or any of the parent directories): .git\nsecond line\n", "fatal: not a git repository (or any of the parent directories): .git"],
    ["", "git exited 128"],
  ])("refuses a checkout git cannot read (%j), before any proposal", (stderr, cause) => {
    const fake = fakeIo({ "git rev-parse --git-dir": { status: 128, stderr } }, { "/r/REGISTER.md": register("| A1 | approved | 3c3c3c3c3 |") });
    expect([registersCommand(fake.io, "/r/docketkit", ["normalise", "/r/REGISTER.md", "/c"]), fake.out(), fake.err(), fake.lines()]).toEqual([1, "", `error: cannot read the git repository /c: ${cause}\n`, ["git rev-parse --git-dir"]]);
  });
  it("asks git once for a hash named twice", () => {
    const fake = fakeIo({ [shown("3c3c3c3c3")]: { stdout: "fix(core): one\n" } }, { "/r/REGISTER.md": register("| A1 | applied | 3c3c3c3c3 |", "| A2 | fixed | 3c3c3c3c3 |") });
    expect([registersCommand(fake.io, "/r/docketkit", ["normalise", "/r/REGISTER.md", "/c"]), fake.calls.map((call) => [call.line, call.cwd])]).toEqual([0, [["git rev-parse --git-dir", "/c"], [shown("3c3c3c3c3"), "/c"]]]);
  });
  it.each([[["normalise"]], [["normalise", "/r/REGISTER.md"]], [["status", "/r/REGISTER.md", "/c"]], [["normalise", "/r/REGISTER.md", "/c", "extra"]]])("refuses %j as a usage error", (args) => {
    const fake = fakeIo({});
    expect([registersCommand(fake.io, "/r/docketkit", args), fake.err()]).toEqual([2, "error: expected: status, check, tsv, normalise, rows, close, record, link, history or query, with its arguments (see: /r/docketkit --help)\n"]);
  });
  it("names a register it cannot read, and prints a register's problems", () => {
    const missing = fakeIo({});
    expect([registersCommand(missing.io, "/r/docketkit", ["normalise", "/r/REGISTER.md", "/c"]), missing.err()]).toEqual([1, "error: cannot read /r/REGISTER.md: no such file\n"]);
    const broken = fakeIo({}, { "/r/REGISTER.md": register("| A1 | open |") });
    expect([registersCommand(broken.io, "/r/docketkit", ["normalise", "/r/REGISTER.md", "/c"]), broken.out(), broken.err(), broken.calls]).toEqual([
      1,
      "/r/REGISTER.md: line 3: 2 cells, the header has 3\n",
      "error: 1 problem(s) in /r/REGISTER.md, listed above\n",
      [],
    ]);
  });
});
