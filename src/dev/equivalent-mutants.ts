/**
 * The register of equivalent mutants, `mutants-equivalent.txt`, held both ways to the
 * Stryker disable comments of the sources: each comment is in the one form and listed, and
 * each entry names a comment that exists. A comment names its mutators and a reason; a
 * disable of every mutator, of a block or of a whole file is refused, so that no comment
 * hides more than the mutators it names on the line it precedes. Each entry also counts the
 * mutants its line holds of those mutators, and Stryker's report is held to that count, so that a
 * comment whose reason speaks of one mutant cannot hide a second (`ignoredProblems`).
 */
import { escaped } from "../escaped.ts";
import { fail, READ_LIMITS, unreadCause, type Io } from "../io.ts";

/** A disable comment: the source it is in, the mutators it names, and its reason. */
export interface Disable {
  /** The source, relative to the package. */
  readonly path: string;
  /** The mutators, as written: names joined by commas. */
  readonly mutators: string;
  /** Why no test can kill those mutants. */
  readonly reason: string;
}

/** A disable comment of a source, with the line it disables, counted from 1. */
export interface Comment extends Disable {
  /** The line after the comment, whose mutants of its mutators Stryker ignores. */
  readonly line: number;
}

/** An entry of the register, with the count of mutants it states its line holds. */
export interface Entry extends Disable {
  /** How many mutants of its mutators the disabled line holds, as Stryker's report must show them ignored. */
  readonly count: number;
}

/** What a reader found: the disables, and one line per problem. */
export interface Read<T extends Disable> {
  /** The disables read, in their order. */
  readonly disables: readonly T[];
  /** One line per problem. */
  readonly problems: readonly string[];
}

/** Mutator names, each opening with a capital, joined by commas. */
const MUTATORS = "[A-Z][A-Za-z]*(?:,[A-Z][A-Za-z]*)*";

/** The flags of the patterns built from text: Unicode, as every pattern of the package. */
// Stryker disable next-line StringLiteral: the patterns hold no construct whose meaning the u flag changes (no class or escape reaches past the BMP differently)
const UNICODE = "u";

/** The one form of a disable comment. */
const COMMENT = new RegExp(`^\\s*// Stryker disable next-line (${MUTATORS}): (\\S.*)$`, UNICODE);

/**
 * Any comment that speaks to Stryker, in whatever form: a line or block comment opening on Stryker's
 * word, after a space or at the line's start. A block comment whose word stands on a later line
 * (its opening alone, then `Stryker disable all` and its end) is not seen: no formatter or editor writes one, only
 * an author bent on hiding a disable, which is outside this check's scope.
 */
const STRYKER = /(?:^|\s)(?:\/\/|\/\*+)\s*stryker\s+(?:disable|restore)/iu;

/** The one form of a register's entry: a source's path, its mutators, its reason. */
const ENTRY = new RegExp(`^([^\\s:]+\\.ts) (${MUTATORS}) x([1-9][0-9]?): (\\S.*)$`, UNICODE);

/** The disables of a source, and a problem for each Stryker comment not in the one form. */
export function disablesOf(path: string, text: string): Read<Comment> {
  const disables: Comment[] = [];
  const problems: string[] = [];
  text.split("\n").forEach((line, index) => {
    if (!STRYKER.test(line)) {
      return;
    }
    const match = COMMENT.exec(line);
    if (match === null) {
      problems.push(`${escaped(path, path.length)}:${String(index + 1)}: a Stryker comment not in the form "// Stryker disable next-line <Mutator>: <reason>"`);
      return;
    }
    disables.push({ path, mutators: String(match[1]), reason: String(match[2]), line: index + 2 });
  });
  return { disables, problems };
}

/** The entries of the register, `<path> <Mutator> x<count>: <reason>` per line, blank lines and `#` lines apart. */
export function entriesOf(text: string): Read<Entry> {
  const disables: Entry[] = [];
  const problems: string[] = [];
  text.split("\n").forEach((line, index) => {
    if (line === "" || line.startsWith("#")) {
      return;
    }
    const match = ENTRY.exec(line);
    if (match === null) {
      problems.push(`mutants-equivalent.txt:${String(index + 1)}: not in the form "<path> <Mutator> x<count>: <reason>"`);
      return;
    }
    disables.push({ path: String(match[1]), mutators: String(match[2]), count: Number(match[3]), reason: String(match[4]) });
  });
  return { disables, problems };
}

/** One disable as the register writes it. */
function entry(disable: Disable): string {
  return `${disable.path} ${disable.mutators}: ${disable.reason}`;
}

/** The problems between the comments and the register, both ways, each comment counted as often as it is written. */
export function compared(comments: readonly Disable[], entries: readonly Disable[]): readonly string[] {
  const left = entries.map(entry);
  const problems: string[] = [];
  // Compared as written, printed escaped: a path or a reason may hold what a terminal hides.
  for (const comment of comments.map(entry)) {
    const at = left.indexOf(comment);
    if (at === -1) {
      problems.push(`not in mutants-equivalent.txt: ${escaped(comment, comment.length)}`);
    } else {
      left.splice(at, 1);
    }
  }
  return [...problems, ...left.map((stale) => `stale in mutants-equivalent.txt: ${escaped(stale, stale.length)}`)];
}

/** A mutant of Stryker's report, as the check reads it: its mutator, its status and its line. */
interface Mutant {
  /** The mutator's name. */
  readonly mutator: string;
  /** Its status, `Ignored` for one a disable comment hid. */
  readonly status: string;
  /** The line it starts on, counted from 1. */
  readonly line: number;
}

/** What the report held to the register: the problems, and how many disabled lines and sources it read. */
export interface Held {
  /** One line per problem. */
  readonly problems: readonly string[];
  /** The disable comments of the sources read. */
  readonly lines: number;
  /** The sources the report holds. */
  readonly sources: number;
}

/** A report's key: a source of the package, as Stryker run from the package names it. */
const REPORT_KEY = /^src\/[^\s:\p{Cc}\p{Cf}]+\.ts$/u;

/** Whether `value` is an object and no array, so that its keys can be read. */
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A mutant of the report's JSON, or `undefined` for one not in the shape Stryker writes. */
function mutantOf(value: unknown): Mutant | undefined {
  if (!isObject(value) || typeof value["mutatorName"] !== "string" || typeof value["status"] !== "string") {
    return undefined;
  }
  const location = value["location"];
  const start = isObject(location) ? location["start"] : undefined;
  const line = isObject(start) ? start["line"] : undefined;
  return typeof line === "number" ? { mutator: value["mutatorName"], status: value["status"], line } : undefined;
}

/** The sources of Stryker's JSON report, each with its text and its mutants, or why the report is not one Stryker writes. */
function reportFiles(report: unknown): ReadonlyMap<string, { readonly source: string; readonly mutants: readonly Mutant[] }> | string {
  const files = isObject(report) ? report["files"] : undefined;
  if (!isObject(files)) {
    return "the report holds no files";
  }
  if (Object.keys(files).length === 0) {
    return "the report holds no sources";
  }
  const read = new Map<string, { readonly source: string; readonly mutants: readonly Mutant[] }>();
  for (const [path, file] of Object.entries(files)) {
    const listed = isObject(file) ? file["mutants"] : undefined;
    const mutants = Array.isArray(listed) ? listed.map(mutantOf) : [undefined];
    const whole = mutants.filter((mutant) => mutant !== undefined);
    if (!isObject(file) || typeof file["source"] !== "string" || whole.length < mutants.length) {
      return `the report's ${escaped(path, 200)} is not in the shape Stryker writes`;
    }
    read.set(path, { source: file["source"], mutants: whole });
  }
  return read;
}

/**
 * The problems between Stryker's JSON report and the register: a source not keyed as a source of
 * the package, a Stryker comment not in the one form, a mutant ignored on a line no disable comment
 * precedes, a disabled line whose ignored mutants are not as many as its entry counts, and, as
 * `compared` names them, a comment with no entry and an entry of the source with no comment. Only
 * the sources the report holds are read, as a run of some sources gives them.
 */
export function ignoredProblems(report: unknown, entries: readonly Entry[]): Held {
  const files = reportFiles(report);
  if (typeof files === "string") {
    return { problems: [files], lines: 0, sources: 0 };
  }
  const problems: string[] = [];
  let lines = 0;
  for (const [path, { source, mutants }] of files) {
    if (!REPORT_KEY.test(path)) {
      problems.push(`the report's ${escaped(path, 200)} is not a source of the package, src/<path>.ts`);
      continue;
    }
    const read = disablesOf(path, source);
    const comments = read.disables;
    lines += comments.length;
    problems.push(...read.problems);
    const ignored = mutants.filter((mutant) => mutant.status === "Ignored");
    for (const mutant of ignored.filter(({ line }) => !comments.some((comment) => comment.line === line))) {
      problems.push(`${escaped(path, 200)}:${String(mutant.line)}: an ignored ${escaped(mutant.mutator, 40)} mutant under no disable comment`);
    }
    const left = entries.filter((listed) => listed.path === path);
    for (const comment of comments) {
      const at = left.findIndex((listed) => listed.mutators === comment.mutators && listed.reason === comment.reason);
      const count = ignored.filter(({ line }) => line === comment.line).length;
      const [stated] = left.splice(at, at === -1 ? 0 : 1);
      if (stated !== undefined && stated.count !== count) {
        problems.push(`${escaped(path, 200)}:${String(comment.line)}: ${String(count)} mutant(s) ignored, the register counts ${String(stated.count)}`);
      }
    }
    problems.push(...compared(comments, entries.filter((listed) => listed.path === path)));
  }
  return { problems, lines, sources: files.size };
}

/** Whether the arguments are two, a report's path and a register's. */
function isPair(args: readonly string[]): args is readonly [string, string] {
  return args.length === 2;
}

/** The command's usage. */
const USAGE = "node src/dev/bin.ts <Stryker's mutation.json> <mutants-equivalent.txt>";

/**
 * `<report> <register>`: 0 when every disabled line of the sources the report
 * holds hides exactly the mutants its entry counts, 1 with each problem on stdout, 2 for a usage
 * error.
 */
export function equivalentMutantsCommand(io: Io, args: readonly string[]): number {
  if (args.length === 1 && args[0] === "--help") {
    io.out(`usage: ${USAGE}\n`);
    return 0;
  }
  if (!isPair(args)) {
    return fail(io, `expected: <report> <register> (see: node src/dev/bin.ts --help)`, 2);
  }
  const [reportPath, registerPath] = args;
  const report = io.read(reportPath, READ_LIMITS.report);
  if (report.kind !== "text") {
    return fail(io, `${escaped(reportPath, 200)}: cannot be read: ${unreadCause(report)}`, 1);
  }
  const register = io.read(registerPath, READ_LIMITS.text);
  if (register.kind !== "text") {
    return fail(io, `${escaped(registerPath, 200)}: cannot be read: ${unreadCause(register)}`, 1);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(report.text);
  } catch {
    return fail(io, `${escaped(reportPath, 200)}: not JSON`, 1);
  }
  const entries = entriesOf(register.text);
  const held = ignoredProblems(parsed, entries.disables);
  const problems = [...entries.problems, ...held.problems];
  for (const problem of problems) {
    io.out(`${problem}\n`);
  }
  if (problems.length > 0) {
    return fail(io, `${String(problems.length)} problem(s) between ${escaped(reportPath, 200)} and ${escaped(registerPath, 200)}, listed above`, 1);
  }
  io.out(`equivalent-mutants: every disabled line hides the mutants its entry counts (${String(held.lines)} disabled line(s) in ${String(held.sources)} source(s))\n`);
  return 0;
}
