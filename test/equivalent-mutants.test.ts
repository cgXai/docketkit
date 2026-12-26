import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { compared, disablesOf, entriesOf, equivalentMutantsCommand, ignoredProblems } from "../src/dev/equivalent-mutants.ts";
import { withoutGit } from "../src/process.ts";
import { fakeIo } from "./fake.ts";

describe("disablesOf", () => {
  it("reads each disable comment in the one form, with its mutators and reason", () => {
    expect(disablesOf("src/a.ts", "x;\n  // Stryker disable next-line StringLiteral: no test sees it; equivalent.\n// Stryker disable next-line ConditionalExpression,LogicalOperator: both hold.\n")).toEqual({
      disables: [
        { path: "src/a.ts", mutators: "StringLiteral", reason: "no test sees it; equivalent.", line: 3 },
        { path: "src/a.ts", mutators: "ConditionalExpression,LogicalOperator", reason: "both hold.", line: 4 },
      ],
      problems: [],
    });
  });
  // Each broader or looser form: every mutator, a block, a file, no reason, no colon, a space in the list.
  it.each([
    "// Stryker disable next-line all: everything",
    "// Stryker disable StringLiteral: from here on",
    "// Stryker disable all",
    "// Stryker restore all",
    "/* Stryker disable next-line StringLiteral: a block comment */",
    "// Stryker disable next-line StringLiteral:",
    "// Stryker disable next-line StringLiteral",
    "// Stryker disable next-line StringLiteral, LogicalOperator: a space",
    "// stryker disable next-line StringLiteral: lower case",
    "// Stryker  disable next-line StringLiteral: two spaces",
    "x; // Stryker disable next-line StringLiteral: after code",
    "/** Stryker disable next-line StringLiteral: a doc comment */",
    "//Stryker disable next-line StringLiteral: no space",
  ])("refuses %j", (line) => {
    expect(disablesOf("src/a.ts", `x;\n${line}\n`)).toEqual({ disables: [], problems: ['src/a.ts:2: a Stryker comment not in the form "// Stryker disable next-line <Mutator>: <reason>"'] });
  });
  it("leaves a source without a Stryker comment alone, prose and strings that name one included", () => {
    expect(disablesOf("src/a.ts", '// disable next-line: not Stryker\'s\n * Stryker disable comments, in prose\nconst form = "// Stryker disable next-line";\n')).toEqual({ disables: [], problems: [] });
  });
});

describe("entriesOf", () => {
  it("reads each entry, blank lines and comment lines apart", () => {
    expect(entriesOf("# The register.\n\nsrc/a.ts StringLiteral x1: no test sees it.\nsrc/b.ts ConditionalExpression,LogicalOperator x12: both.\n")).toEqual({
      disables: [
        { path: "src/a.ts", mutators: "StringLiteral", count: 1, reason: "no test sees it." },
        { path: "src/b.ts", mutators: "ConditionalExpression,LogicalOperator", count: 12, reason: "both." },
      ],
      problems: [],
    });
  });
  it.each([
    "src/a.ts StringLiteral x1:",
    "src/a.ts all x1: everything",
    "src/a.ts: StringLiteral x1: x",
    " src/a.ts StringLiteral x1: x",
    "src/a.ts  StringLiteral x1: x",
    "src/a.ts StringLiteral: no count",
    "src/a.ts StringLiteral x0: none",
    "src/a.ts StringLiteral x01: a zero first",
    "src/a.ts StringLiteral x100: three digits",
    "src/a.ts StringLiteral x1 : a space",
    "src/a.ts StringLiteralx1: no space",
  ])("refuses %j", (line) => {
    expect(entriesOf(`# x\n${line}\n`)).toEqual({ disables: [], problems: ['mutants-equivalent.txt:2: not in the form "<path> <Mutator> x<count>: <reason>"'] });
  });
});

describe("compared", () => {
  const one = { path: "src/a.ts", mutators: "StringLiteral", reason: "r." };
  const other = { path: "src/b.ts", mutators: "StringLiteral", reason: "r." };
  it("accepts comments the register lists exactly, each as often as written", () => {
    expect(compared([one, one, other], [other, one, one])).toEqual([]);
  });
  it("names a comment not listed, and an entry no comment holds", () => {
    expect(compared([one, one], [one, { ...one, reason: "another." }])).toEqual(["not in mutants-equivalent.txt: src/a.ts StringLiteral: r.", "stale in mutants-equivalent.txt: src/a.ts StringLiteral: another."]);
  });
});

/** A source of two disables, on lines 2 and 5, as a report holds it. */
const SOURCE = ["x;", "// Stryker disable next-line StringLiteral: r.", 'const a = "a";', "// Stryker disable next-line ConditionalExpression: s.", "if (b) {}", ""].join("\n");

/** A mutant of a report: `mutator` on `line`, ignored unless `status` says otherwise. */
function mutant(mutator: string, line: number, status = "Ignored"): unknown {
  return { mutatorName: mutator, status, location: { start: { line, column: 1 }, end: { line, column: 2 } } };
}

/** A report holding `src/a.ts` as `SOURCE` with these mutants. */
function report(...mutants: readonly unknown[]): unknown {
  return { schemaVersion: "1", files: { "src/a.ts": { language: "typescript", source: SOURCE, mutants } } };
}

/** The register's entries for `SOURCE`'s two disables, counting `strings` and `conditions` mutants. */
function entries(strings: number, conditions: number): ReturnType<typeof entriesOf>["disables"] {
  return entriesOf(`src/a.ts StringLiteral x${String(strings)}: r.\nsrc/a.ts ConditionalExpression x${String(conditions)}: s.\n`).disables;
}

/** The problems `ignoredProblems` finds, without its counts. */
function problemsOf(value: unknown, read: Parameters<typeof ignoredProblems>[1]): readonly string[] {
  return ignoredProblems(value, read).problems;
}

describe("ignoredProblems", () => {
  it("accepts a report whose every disabled line hides the mutants its entry counts, killed ones beside them", () => {
    expect(problemsOf(report(mutant("StringLiteral", 3), mutant("ConditionalExpression", 5), mutant("ConditionalExpression", 5), mutant("StringLiteral", 3, "Killed"), mutant("BooleanLiteral", 1, "Killed")), entries(1, 2))).toEqual([]);
  });
  // The cheat this check exists for: a reason that speaks of one mutant while its line hides two.
  it("names a disabled line hiding more mutants, or fewer, than its entry counts", () => {
    expect(problemsOf(report(mutant("StringLiteral", 3), mutant("StringLiteral", 3), mutant("ConditionalExpression", 5)), entries(1, 2))).toEqual([
      "src/a.ts:3: 2 mutant(s) ignored, the register counts 1",
      "src/a.ts:5: 1 mutant(s) ignored, the register counts 2",
    ]);
  });
  it("names a mutant ignored under no disable comment, and a comment of the report's source with no entry", () => {
    expect(problemsOf(report(mutant("StringLiteral", 3), mutant("Regex", 1), mutant("ConditionalExpression", 5)), entries(1, 1).slice(0, 1))).toEqual([
      "src/a.ts:1: an ignored Regex mutant under no disable comment",
      "not in mutants-equivalent.txt: src/a.ts ConditionalExpression: s.",
    ]);
  });
  it("names an entry of the report's source that no comment of it holds, and a Stryker comment not in the one form", () => {
    const odd = `${SOURCE}// Stryker disable all\n`;
    const read = entriesOf("src/a.ts StringLiteral x1: r.\nsrc/a.ts ConditionalExpression x1: s.\nsrc/a.ts Regex x1: gone.\n").disables;
    expect(problemsOf({ files: { "src/a.ts": { source: odd, mutants: [mutant("StringLiteral", 3), mutant("ConditionalExpression", 5)] } } }, read)).toEqual([
      'src/a.ts:6: a Stryker comment not in the form "// Stryker disable next-line <Mutator>: <reason>"',
      "stale in mutants-equivalent.txt: src/a.ts Regex: gone.",
    ]);
  });
  it.each([
    ["pkg/src/a.ts", "pkg/src/a.ts"],
    ["a.ts", "a.ts"],
    ["src/a.js", "src/a.js"],
    ["src/a b.ts", "src/a b.ts"],
    ["/src/a.ts", "/src/a.ts"],
    ["src/a.ts.map", "src/a.ts.map"],
    ["src/:.ts", "src/:.ts"],
    ["src/\u202ea.ts", "src/\\u202ea.ts"],
    ["src/a\u200b.ts", "src/a\\u200b.ts"],
    ["src/a\u0085.ts", "src/a\\u0085.ts"],
  ])("refuses a report key that is not a source of the package, src/<path>.ts: %j", (key, said) => {
    const held = ignoredProblems({ files: { [key]: { source: SOURCE, mutants: [mutant("StringLiteral", 3)] }, "src/a.ts": { source: SOURCE, mutants: [mutant("StringLiteral", 3), mutant("ConditionalExpression", 5)] } } }, entries(1, 1));
    expect(held).toEqual({ problems: [`the report's ${said} is not a source of the package, src/<path>.ts`], lines: 2, sources: 2 });
  });
  // A path or a reason the register or a source writes may hold what a terminal hides: printed escaped.
  it("prints the paths and reasons it names escaped", () => {
    const hidden = { path: "src/\u202ea.ts", mutators: "StringLiteral", reason: "r\u200b.", line: 3 };
    expect([
      disablesOf("src/\u202ea.ts", "x;\n// Stryker disable all\n").problems,
      compared([hidden], [{ ...hidden, reason: "r\u2066." }]),
    ]).toEqual([
      ['src/\\u202ea.ts:2: a Stryker comment not in the form "// Stryker disable next-line <Mutator>: <reason>"'],
      ["not in mutants-equivalent.txt: src/\\u202ea.ts StringLiteral: r\\u200b.", "stale in mutants-equivalent.txt: src/\\u202ea.ts StringLiteral: r\\u2066."],
    ]);
  });
  it("counts the disabled lines and the sources it read", () => {
    const files = { "src/a.ts": { source: SOURCE, mutants: [mutant("StringLiteral", 3), mutant("ConditionalExpression", 5)] }, "src/b.ts": { source: "x;\n", mutants: [] }, "src/c/d.ts": { source: SOURCE.replaceAll(": r.", ": q."), mutants: [mutant("StringLiteral", 3), mutant("ConditionalExpression", 5)] } };
    const read = entriesOf("src/a.ts StringLiteral x1: r.\nsrc/a.ts ConditionalExpression x1: s.\nsrc/c/d.ts StringLiteral x1: q.\nsrc/c/d.ts ConditionalExpression x1: s.\n").disables;
    expect(ignoredProblems({ files }, read)).toEqual({ problems: [], lines: 4, sources: 3 });
  });
  it("pairs each comment with its own entry, two alike counted apart", () => {
    const twice = ["// Stryker disable next-line StringLiteral: r.", '"a";', "// Stryker disable next-line StringLiteral: r.", '"b" + "c";', ""].join("\n");
    const read = entriesOf("src/a.ts StringLiteral x1: r.\nsrc/a.ts StringLiteral x2: r.\n").disables;
    expect(problemsOf({ files: { "src/a.ts": { source: twice, mutants: [mutant("StringLiteral", 2), mutant("StringLiteral", 4), mutant("StringLiteral", 4)] } } }, read)).toEqual([]);
  });
  it("compares each source's comments with that source's entries only", () => {
    const once = ["// Stryker disable next-line StringLiteral: r.", '"a" + "b";', ""].join("\n");
    const read = entriesOf("src/b.ts StringLiteral x2: r.\nsrc/a.ts StringLiteral x1: r.\n").disables;
    const files = { "src/a.ts": { source: once, mutants: [mutant("StringLiteral", 2)] }, "src/b.ts": { source: once, mutants: [mutant("StringLiteral", 2), mutant("StringLiteral", 2)] } };
    expect(problemsOf({ files }, read)).toEqual([]);
  });
  // Each comment takes the entry of its mutators and its reason both, whatever the entries' order.
  it("pairs each comment with the entry of its mutators and its reason", () => {
    const three = ["// Stryker disable next-line StringLiteral: s.", "a;", "// Stryker disable next-line Regex: s.", "b;", "// Stryker disable next-line StringLiteral: t.", "c;", ""].join("\n");
    const read = entriesOf("src/a.ts Regex x2: s.\nsrc/a.ts StringLiteral x3: t.\nsrc/a.ts StringLiteral x1: s.\n").disables;
    const mutants = [mutant("StringLiteral", 2), mutant("Regex", 4), mutant("Regex", 4), mutant("StringLiteral", 6), mutant("StringLiteral", 6), mutant("StringLiteral", 6)];
    expect(problemsOf({ files: { "src/a.ts": { source: three, mutants } } }, read)).toEqual([]);
  });
  it("takes no entry for a comment the register lacks, and still compares the next", () => {
    const two = ["// Stryker disable next-line BooleanLiteral: z.", "a;", "// Stryker disable next-line StringLiteral: x.", "b;", ""].join("\n");
    const read = entriesOf("src/a.ts StringLiteral x1: x.\n").disables;
    const mutants = [mutant("BooleanLiteral", 2), mutant("StringLiteral", 4), mutant("StringLiteral", 4)];
    expect(problemsOf({ files: { "src/a.ts": { source: two, mutants } } }, read)).toEqual(["src/a.ts:4: 2 mutant(s) ignored, the register counts 1", "not in mutants-equivalent.txt: src/a.ts BooleanLiteral: z."]);
  });
  it("reads only the sources the report holds, and the entries of each source alone", () => {
    expect(problemsOf({ files: { "src/b.ts": { source: "x;\n", mutants: [] } } }, entries(1, 1))).toEqual([]);
  });
  it.each([
    [null, "the report holds no files"],
    [{}, "the report holds no files"],
    [{ files: [] }, "the report holds no files"],
    [{ files: {} }, "the report holds no sources"],
    [{ files: { "src/a.ts": null } }, "the report's src/a.ts is not in the shape Stryker writes"],
    [{ files: { "src/a.ts": { source: 1, mutants: [] } } }, "the report's src/a.ts is not in the shape Stryker writes"],
    [{ files: { "src/a.ts": { source: "", mutants: {} } } }, "the report's src/a.ts is not in the shape Stryker writes"],
    [{ files: { "src/a.ts": { source: "", mutants: [null] } } }, "the report's src/a.ts is not in the shape Stryker writes"],
    [{ files: { "src/a.ts": { source: "", mutants: [{ mutatorName: 1, status: "Ignored", location: { start: { line: 1 } } }] } } }, "the report's src/a.ts is not in the shape Stryker writes"],
    [{ files: { "src/a.ts": { source: "", mutants: [{ mutatorName: "Regex", status: 1, location: { start: { line: 1 } } }] } } }, "the report's src/a.ts is not in the shape Stryker writes"],
    [{ files: { "src/a.ts": { source: "", mutants: [{ mutatorName: "Regex", status: "Ignored" }] } } }, "the report's src/a.ts is not in the shape Stryker writes"],
    [{ files: { "src/a.ts": { source: "", mutants: [{ mutatorName: "Regex", status: "Ignored", location: { start: 1 } }] } } }, "the report's src/a.ts is not in the shape Stryker writes"],
    [{ files: { "src/a.ts": { source: "", mutants: [{ mutatorName: "Regex", status: "Ignored", location: { start: { line: "1" } } }] } } }, "the report's src/a.ts is not in the shape Stryker writes"],
    [{ files: { "src/\u001b.ts": null } }, "the report's src/\\u001b.ts is not in the shape Stryker writes"],
  ])("refuses a report not in Stryker's shape: %j", (value, problem) => {
    expect(ignoredProblems(value, [])).toEqual({ problems: [problem], lines: 0, sources: 0 });
  });
});

describe("equivalentMutantsCommand", () => {
  const files = { "/m.json": JSON.stringify(report(mutant("StringLiteral", 3), mutant("ConditionalExpression", 5))), "/e.txt": "src/a.ts StringLiteral x1: r.\nsrc/a.ts ConditionalExpression x1: s.\n" };
  it("passes a report its register counts, saying so", () => {
    const fake = fakeIo({}, files);
    expect([equivalentMutantsCommand(fake.io, ["/m.json", "/e.txt"]), fake.out(), fake.err()]).toEqual([0, "equivalent-mutants: every disabled line hides the mutants its entry counts (2 disabled line(s) in 1 source(s))\n", ""]);
  });
  it("lists each problem, the register's own first, then one summary", () => {
    const fake = fakeIo({}, { ...files, "/e.txt": "bad\nsrc/a.ts StringLiteral x2: r.\n" });
    expect([equivalentMutantsCommand(fake.io, ["/m.json", "/e.txt"]), fake.out(), fake.err()]).toEqual([
      1,
      'mutants-equivalent.txt:1: not in the form "<path> <Mutator> x<count>: <reason>"\nsrc/a.ts:3: 1 mutant(s) ignored, the register counts 2\nnot in mutants-equivalent.txt: src/a.ts ConditionalExpression: s.\n',
      "error: 3 problem(s) between /m.json and /e.txt, listed above\n",
    ]);
  });
  it.each([
    [{ "/e.txt": files["/e.txt"] }, "error: /m.json: cannot be read: no such file\n"],
    [{ "/m.json": files["/m.json"] }, "error: /e.txt: cannot be read: no such file\n"],
    [{ ...files, "/m.json": "{" }, "error: /m.json: not JSON\n"],
  ])("refuses a file it cannot read or parse, naming it", (given, said) => {
    const fake = fakeIo({}, given);
    expect([equivalentMutantsCommand(fake.io, ["/m.json", "/e.txt"]), fake.out(), fake.err()]).toEqual([1, "", said]);
  });
  it.each([[[]], [["/m.json"]], [["/m.json", "/e.txt", "x"]]])("refuses %j as a usage error", (args) => {
    const fake = fakeIo({}, files);
    expect([equivalentMutantsCommand(fake.io, args), fake.out(), fake.err()]).toEqual([2, "", "error: expected: <report> <register> (see: node src/dev/bin.ts --help)\n"]);
  });
  // Only --help alone asks for the usage; beside another argument it is a report's path.
  it("reads --help beside another argument as a report's path", () => {
    const fake = fakeIo({}, files);
    expect([equivalentMutantsCommand(fake.io, ["--help", "/e.txt"]), fake.out(), fake.err()]).toEqual([1, "", "error: --help: cannot be read: no such file\n"]);
  });
  it("prints its usage for --help", () => {
    const fake = fakeIo({}, files);
    expect([equivalentMutantsCommand(fake.io, ["--help"]), fake.out(), fake.err()]).toEqual([0, "usage: node src/dev/bin.ts <Stryker's mutation.json> <mutants-equivalent.txt>\n", ""]);
  });
});

/**
 * The top of the repository, found through git without git's variables: the package is read as its
 * repository holds it, since a mutation run tests a copy whose sources Stryker has rewritten, disable
 * comments included, deeper in the same tree.
 */
const TOP = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd: import.meta.dirname, env: withoutGit(process.env), encoding: "utf8" });

/** The package: the top of the repository git found. */
const PACKAGE = TOP.stdout.trim();

/** Every TypeScript source under `src/`, relative to the package. */
function sources(): readonly string[] {
  return readdirSync(join(PACKAGE, "src"), { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith(".ts"))
    // As the report and the register write it: joined by "/" on every system, whose own separator may differ.
    .map((path) => ["src", ...path.split(sep)].join("/"))
    .sort();
}

describe("the package's register of equivalent mutants", () => {
  // Found with git's variables removed, as a hook running the tests would pass them on.
  it("finds the repository through git, whatever git's variables say", () => {
    expect([TOP.status, TOP.stderr]).toStrictEqual([0, ""]);
  });
  it("lists every disable comment of src/, and nothing else", () => {
    const read = sources().map((path) => disablesOf(path, readFileSync(join(PACKAGE, path), "utf8")));
    const register = entriesOf(readFileSync(join(PACKAGE, "mutants-equivalent.txt"), "utf8"));
    expect([...read.flatMap((source) => source.problems), ...register.problems, ...compared(read.flatMap((source) => source.disables), register.disables)]).toEqual([]);
  });
  it("reads the sources it holds, a disable among them, from the package itself", () => {
    expect(readFileSync(join(PACKAGE, "mutants-equivalent.txt"), "utf8")).toMatch(/^# The equivalent mutants of this package: /u);
    expect(sources()).toContain("src/registers/read.ts");
    expect(disablesOf("src/registers/read.ts", readFileSync(join(PACKAGE, "src/registers/read.ts"), "utf8")).disables).toHaveLength(1);
  });
});
