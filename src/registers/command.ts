import { escaped, holdsUnshown } from "../escaped.ts";
import { absolute } from "../paths.ts";
import { fail, READ_LIMITS, unreadCause, type Io, type Outcome, type ReadLimit } from "../io.ts";
import { PRINTED, readRegister, readRoster, type RegisterRead, type RosterRead, type Row, type OwnerState } from "./read.ts";
import { propose } from "./normalise.ts";
import { readRows, rowsText } from "./rows.ts";
import { closeReview, isStoreCommand, storeCommand, storedRegister, storeUsage } from "../store/command.ts";
import { isReview, isTime } from "../store/events.ts";
import { boardSteps, type Steps } from "../board.ts";
import { cautionOf } from "./caution.ts";
import { filingOf, statusLines, statusOf, straysOf, strayWhy, written, type Stray } from "./status.ts";
import { type Landing, tsvLines } from "./tsv.ts";

/** The option that names a board, as the usage writes it. */
const BOARD_OPTION = "[--board <checkout> <ref> <path>]";

/** A board named: the checkout whose git shows it, the ref, and its path in that ref. */
interface Board {
  /** The checkout git runs in. */
  readonly checkout: string;
  /** The ref the board is read at. */
  readonly ref: string;
  /** The board's path in that ref. */
  readonly path: string;
}

/** The options that open a command's arguments. */
interface Options {
  /** The boards named. */
  readonly boards: readonly Board[];
  /** Whether `--closed` was given, once. */
  readonly closed: boolean;
  /** The day given by `--since`, unchecked, once. */
  readonly since: string | undefined;
  /** Whether `--rows` was given, once: the register named is a file of canonical rows. */
  readonly rows: boolean;
  /** The store given by `--store`, once: the register named is a review of that store. */
  readonly store: string | undefined;
  /** The time given by `--at`, unchecked, once: when `close` closes the review. */
  readonly at: string | undefined;
  /** The arguments after the options. */
  readonly rest: readonly string[];
}

/** Whether `values` are three: a list of strings has no hole, so its length says it. */
function isTriple(values: readonly string[]): values is readonly [string, string, string] {
  return values.length === 3;
}

/** The options that open a command's arguments, and the arguments after them, or why one is not in its form: unknown, given twice, or short of its values. */
function optionsOf(args: readonly string[]): Options | string {
  const boards: Board[] = [];
  let closed = false;
  let rows = false;
  let since: string | undefined;
  let store: string | undefined;
  let time: string | undefined;
  let at = 0;
  for (let option = args[at]; option?.startsWith("--") === true; option = args[at]) {
    const values = args.slice(at + 1, at + 4);
    const [day] = values;
    switch (option) {
      case "--closed":
        if (closed) {
          return "--closed given twice";
        }
        closed = true;
        at += 1;
        break;
      case "--rows":
        if (rows) {
          return "--rows given twice";
        }
        rows = true;
        at += 1;
        break;
      case "--store":
      case "--at":
        if ((option === "--store" ? store : time) !== undefined) {
          return `${option} given twice`;
        }
        if (day === undefined) {
          return option === "--store" ? "--store takes a directory" : "--at takes a time YYYY-MM-DDTHH:MM:SSZ";
        }
        if (option === "--store") {
          store = day;
        } else {
          time = day;
        }
        at += 2;
        break;
      case "--since":
        if (since !== undefined) {
          return "--since given twice";
        }
        if (day === undefined) {
          return "--since takes a day YYYY-MM-DD";
        }
        since = day;
        at += 2;
        break;
      case "--board":
        if (!isTriple(values)) {
          return "--board takes a checkout, a ref and a path";
        }
        boards.push({ checkout: values[0], ref: values[1], path: values[2] });
        at += 4;
        break;
      default:
        return `unknown option ${escaped(option, PRINTED)}`;
    }
  }
  return { boards, closed, since, rows, store, at: time, rest: args.slice(at) };
}

/** Each board named, as git shows it at its ref, or the exit code of the error when one cannot be read. */
function boardsOf(io: Io, boards: readonly Board[]): readonly Steps[] | number {
  const read: Steps[] = [];
  for (const { checkout, ref, path } of boards) {
    const where = `${escaped(ref, PRINTED)}:${escaped(path, PRINTED)} in ${escaped(checkout, PRINTED)}`;
    const shown = io.run("git", ["show", "--end-of-options", `${ref}:${path}`], { cwd: checkout });
    if (shown.status !== 0) {
      return fail(io, `cannot read the board ${where}: ${causeOf(shown)}`, 1);
    }
    const steps = boardSteps(shown.stdout);
    if (steps === undefined) {
      return fail(io, `the board ${where} is not one this command reads`, 1);
    }
    read.push(steps);
  }
  return read;
}

/** The usage, as `--help` prints it, the tool named as `bin` runs it. */
function usage(bin: string): string {
  return [
    `usage: ${bin} status ${BOARD_OPTION}... [--since <YYYY-MM-DD>] [--rows | --store <dir>] <register> <roster> <checkout> <ref> [<checkout> <ref>]...`,
    `       ${bin} check ${BOARD_OPTION}... [--since <YYYY-MM-DD>] [--closed] [--rows | --store <dir>] <register> <roster> <checkout> <ref> [<checkout> <ref>]...`,
    `       ${bin} tsv ${BOARD_OPTION}... [--since <YYYY-MM-DD>] [--rows | --store <dir>] <run> <register> <roster> <checkout> <ref> [<checkout> <ref>]...`,
    `       ${bin} normalise <register> <checkout>`,
    `       ${bin} rows <register>`,
    `       ${bin} close --store <dir> --at <YYYY-MM-DDTHH:MM:SSZ> ${BOARD_OPTION}... [--since <YYYY-MM-DD>] <review> <roster> <checkout> <ref> [<checkout> <ref>]...`,
    ...storeUsage(bin),
    "  every path is absolute, a board's apart, which is its path in its ref; a step is filed only where a board holds it",
    "  check --closed also refuses every open or waiting finding, whatever its owner",
    "  rows prints a register's findings as canonical rows; --rows reads the register named as such a file",
    "  --store <dir>: the register named is a review of that store, its findings as last recorded; close closes it once check --closed passes on it",
    "  record, link and close write the store you name, and nothing else; every other command writes nothing",
    "  --since: a commit committed before that day lands nothing; a subject found only before it is ambiguous; without it, a commit of any day lands its subject, so a check after a review gives the review's date",
    "  README.md says what each prints",
    "",
  ].join("\n");
}

/** Why a path given cannot be used as given, or `undefined`: a hint names it whole, so it is absolute and holds no character `shown` writes as its code. */
function unusable(path: string): string | undefined {
  if (holdsUnshown(path)) {
    return `${escaped(path, PRINTED)} holds a control, format or separator character`;
  }
  return absolute(path, process.platform) ? undefined : `${escaped(path, PRINTED)} is not an absolute path`;
}

/** A file's text, read up to `limit` bytes, or the exit code of the error naming it. */
function textOf(io: Io, path: string, limit: ReadLimit = READ_LIMITS.text): string | number {
  const read = io.read(path, limit);
  return read.kind === "text" ? read.text : fail(io, `cannot read ${escaped(path, PRINTED)}: ${unreadCause(read)}`, 1);
}

/** A register read from its file, Markdown or rows (`rows`), or the exit code of the error naming the file. */
function registerAt(io: Io, path: string, rows: boolean): RegisterRead | number {
  const text = textOf(io, path, rows ? READ_LIMITS.rows : READ_LIMITS.text);
  return typeof text === "number" ? text : rows ? readRows(text) : readRegister(text);
}

/** Prints each problem a file has, after its path, and the summary; the exit code, or 0 when there is none. */
function problemsOf(io: Io, files: readonly (readonly [string, RegisterRead | RosterRead])[]): number {
  // Each problem quotes its untrusted parts bounded and escaped where it is built, so that its own words always show.
  const problems = files.flatMap(([path, read]) => read.problems.map((problem) => `${escaped(path, PRINTED)}: ${problem}`));
  if (problems.length === 0) {
    return 0;
  }
  io.out(problems.map((problem) => `${problem}\n`).join(""));
  const holders = files.filter(([, read]) => read.problems.length > 0).map(([path]) => escaped(path, PRINTED));
  return fail(io, `${String(problems.length)} problem(s) in ${holders.join(" and ")}, listed above`, 1);
}

/** Whether `args` are `status`, `check` or `close`, a register, a roster, and one or more pairs of a checkout and a ref. */
function isRead(args: readonly string[]): args is readonly ["status" | "check" | "close", string, string, string, string, ...string[]] {
  return args.length >= 5 && args.length % 2 === 1 && (args[0] === "status" || args[0] === "check" || args[0] === "close");
}

/** Whether `args` are `tsv`, a run's name, then what `status` takes. */
function isTsv(args: readonly string[]): args is readonly ["tsv", string, string, string, string, string, ...string[]] {
  return args.length >= 6 && args.length % 2 === 0 && args[0] === "tsv";
}

/**
 * Why the register's source is not given as its command takes it, or `undefined`: `--rows` and
 * `--store` are two sources, never both; `close` reads the store and takes `--at`, which nothing
 * else takes.
 */
function sourceError(options: Options, closing: boolean): string | undefined {
  if (options.rows && options.store !== undefined) {
    return "--rows and --store name two sources, give one";
  }
  if (closing && (options.store === undefined || options.at === undefined)) {
    return "close takes --store <dir> and --at <YYYY-MM-DDTHH:MM:SSZ>";
  }
  if (!closing && options.at !== undefined) {
    return "--at is close's";
  }
  return options.at === undefined || isTime(options.at) ? undefined : `--at ${escaped(options.at, PRINTED)} is not a time YYYY-MM-DDTHH:MM:SSZ`;
}

/** Why a git command failed: its first line of error, escaped, or its exit status when it wrote none. */
function causeOf(outcome: Outcome): string {
  const line = outcome.stderr.replace(/\n.*/su, "");
  return line === "" ? `git exited ${String(outcome.status)}` : escaped(line, PRINTED);
}

/** Whether `day` is a day of the calendar written `YYYY-MM-DD`, as git's `%cs` writes one. */
function isDay(day: string): boolean {
  // The round trip below refuses anything around the date, so the pattern needs no anchor.
  const parts = /(\d{4})-(\d{2})-(\d{2})/u.exec(day);
  if (parts === null) {
    return false;
  }
  // `setUTCFullYear` takes a year below 100 as it is, where `Date.UTC` would move it to the 1900s.
  const date = new Date(0);
  date.setUTCFullYear(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));
  return date.toISOString().slice(0, 10) === day;
}

/** Where each subject first landed, and the subjects found only before the day given. */
interface Histories {
  /** Each subject's first landing on or after the day given. */
  readonly landings: ReadonlyMap<string, Landing>;
  /** Every subject found, on any day: one not landed is found only before the day given. */
  readonly found: ReadonlySet<string>;
}

/** A line of the history as `git log --format=%cs%x09%s` writes it: a date, a tab, then the subject. */
const LOGGED = /^\d{4}-\d{2}-\d{2}\t/u;

/**
 * Where each subject of the histories first landed: the first ref named that holds it, at its
 * oldest commit there (read oldest first, `--reverse`) committed on or after `since` when one is
 * given; and the subjects found only before it. A line not in git's form is refused, named; the
 * exit code of the error when one is. Dates written `YYYY-MM-DD` compare as text.
 */
function landingsOf(io: Io, histories: readonly (readonly [string, string])[], since: string): Histories | number {
  const landings = new Map<string, Landing>();
  const seen = new Set<string>();
  for (const [checkout, ref] of histories) {
    const log = io.run("git", ["log", "--reverse", "--format=%cs%x09%s", "--end-of-options", ref], { cwd: checkout });
    const where = `cannot read the history of ${escaped(ref, PRINTED)} in ${escaped(checkout, PRINTED)}`;
    if (log.status !== 0) {
      return fail(io, `${where}: ${causeOf(log)}`, 1);
    }
    const lines = log.stdout === "" ? [] : log.stdout.replace(/\n$/u, "").split("\n");
    for (const [index, line] of lines.entries()) {
      if (!LOGGED.test(line)) {
        return fail(io, `${where}: line ${String(index + 1)} is not a date, a tab and a subject: ${escaped(line, PRINTED)}`, 1);
      }
      const subject = line.slice(11);
      const date = line.slice(0, 10);
      seen.add(subject);
      if (date >= since && !landings.has(subject)) {
        landings.set(subject, { date, checkout, ref });
      }
    }
  }
  return { landings, found: seen };
}

/** A commit's subject as the first of `checkouts` that resolves its hash gives it, each answer kept; `undefined` when none does. */
function resolver(io: Io, checkouts: readonly string[]): (hash: string) => string | undefined {
  const subjects = new Map<string, string | undefined>();
  return (hash) => {
    if (!subjects.has(hash)) {
      const shown = checkouts.map((checkout) => io.run("git", ["show", "-s", "--format=%s", "--end-of-options", `${hash}^{commit}`], { cwd: checkout })).find((answer) => answer.status === 0);
      subjects.set(hash, shown?.stdout.replace(/\n.*/su, ""));
    }
    return subjects.get(hash);
  };
}

/** The pairs of a checkout and a ref that follow the register and the roster. */
function historiesOf(args: readonly string[]): readonly (readonly [string, string])[] {
  return args.flatMap((checkout, index) => (index % 2 === 1 ? [] : [[checkout, args.slice(index + 1, index + 2).join("")] as const]));
}

/** A path as a shell reads it back whole: as is when it holds only safe characters, else single-quoted. */
export function shellQuoted(path: string): string {
  return /^[\w/.:@%+=,-]+$/u.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`;
}

/** What check reads beside a row: the roster, the subjects of the refs, the boards. */
interface Settling {
  /** Each owner's state. */
  readonly roster: ReadonlyMap<string, OwnerState>;
  /** The subjects of the refs' histories. */
  readonly subjects: ReadonlySet<string>;
  /** The boards named. */
  readonly boards: readonly Steps[];
  /** The hint that proposes the forms. */
  readonly hint: string;
  /** The refs, named. */
  readonly refs: string;
  /** Whether an open or waiting finding is refused whatever its owner (`--closed`). */
  readonly closed: boolean;
  /** Every subject found: one not landed is found only before `since`. */
  readonly found: ReadonlySet<string>;
  /** The commit rows whose cells name a commit on none of the refs, each with its hash (`straysOf`). */
  readonly strays: ReadonlyMap<Row, Stray>;
  /** Every row of the register, an id's run read together (`cautionOf`). */
  readonly rows: readonly Row[];
  /** The day given by `--since`, or empty. */
  readonly since: string;
}

/**
 * Why a row is not settled, or the empty text when it is: out of its form; a commit, a step or a
 * rejection whose cells beside its disposition name a part, or, but a rejection's, say it has not
 * landed (`cautionOf`); its commit on none of the refs; its step on none of the boards (or no
 * board named), or not named by the words its row quotes (`filingOf`); or open without an active
 * owner.
 */
function unsettled(row: Row, { roster, subjects, boards, hint, refs, closed, found, since, strays, rows }: Settling): string {
  const disposition = row.disposition;
  const owned = (why: string): string => {
    const owner = unowned(row, roster);
    return `${why}${owner === undefined ? "" : `; ${owner}`}`;
  };
  // Only a disposition that settles its row can be undone by its cells: an open or waiting row
  // is held to its owner, and an unread one to its form.
  const caution = cautionOf(row, rows);
  if (caution !== undefined) {
    return owned(caution);
  }
  switch (disposition.kind) {
    case "unread":
      return `not in a form (see: ${hint})`;
    case "commit":
      if (subjects.has(disposition.subject)) {
        const stray = strays.get(row);
        return stray === undefined ? "" : owned(strayWhy(stray, escaped(refs, PRINTED)));
      }
      return owned(found.has(disposition.subject) ? `ambiguous, found on ${escaped(refs, PRINTED)} only before ${since}` : `not found on ${escaped(refs, PRINTED)}`);
    case "step":
      return filingOf(row, boards) === "" ? "" : owned(filingOf(row, boards));
    case "open":
      return closed ? owned("still open") : (unowned(row, roster) ?? "");
    case "waits":
      return closed ? owned("still waiting") : (unowned(row, roster) ?? "");
    case "rejected":
      return "";
  }
}

/** Why a row has no active owner (none named, closed, not on the roster), or `undefined` when its owner is active. */
function unowned(row: Row, roster: ReadonlyMap<string, OwnerState>): string | undefined {
  if (row.owner === undefined) {
    return "no owner";
  }
  const state = roster.get(row.owner);
  if (state === "active") {
    return undefined;
  }
  return `${escaped(row.owner, PRINTED)} ${state === "closed" ? "is closed" : "is not on the roster"}`;
}

/**
 * `check <register> <roster> <checkout> <ref> [<checkout> <ref>]...`: what `status` reads,
 * then, after a line for each table it skipped (`skipped: line N, …`, which changes no exit code),
 * each finding not settled, one line each: a disposition out of its forms, a row whose cells
 * undo its disposition (a part named, or a landing denied), a commit on the refs beside one its
 * cells name on none of them, a commit on none of the refs, a step
 * on none of the boards or not named by its quoted words, an open or waiting finding whose owner
 * is missing, closed or not on the roster. It refuses only when run. Exit 0 when every finding is settled, 1 when one is not.
 */
function check(io: Io, { rows, skipped }: RegisterRead, read: Omit<Settling, "hint" | "rows">, paths: { readonly bin: string; readonly register: string; readonly checkout: string; readonly rows: boolean }): number {
  // The paths are absolute and hold no character `shown` writes as its code (`unusable`), so the
  // hint names them whole; normalise reads a Markdown register, so a rows file points to the forms.
  const hint = paths.rows ? `${paths.bin} --help` : `${paths.bin} normalise ${shellQuoted(paths.register)} ${shellQuoted(paths.checkout)}`;
  // What it did not read, said whatever it finds, so that a person sees each table it skipped.
  io.out(skipped.map((line) => `skipped: line ${String(line)}, a table with no Id and no Disposition column and no state not settled\n`).join(""));
  const problems = rows.flatMap((row) => {
    const why = unsettled(row, { ...read, hint, rows });
    return why === "" ? [] : [`line ${String(row.line)} ${escaped(row.id, PRINTED)}: ${escaped(written(row.disposition), PRINTED)}: ${why}`];
  });
  if (problems.length === 0) {
    io.out(read.closed ? `check --closed: ${String(rows.length)} finding(s), each landed, filed or rejected\n` : `check: ${String(rows.length)} finding(s), each in its form, landed, filed, rejected or with an active owner\n`);
    return 0;
  }
  io.out(problems.map((problem) => `${problem}\n`).join(""));
  return fail(io, `${String(problems.length)} finding(s) not settled in ${escaped(paths.register, PRINTED)}, listed above`, 1);
}

/** Whether `args` are `rows` and a register. */
function isRowsCommand(args: readonly string[]): args is readonly ["rows", string] {
  return args.length === 2 && args[0] === "rows";
}

/**
 * `rows <register>`: prints the register's findings as canonical rows (`rowsText`), the file
 * `--rows` reads, and writes nothing else. Exit 0 when it read it, 1 when it cannot or the
 * register holds a problem (each on stdout, no row printed), 2 for a usage error.
 */
function printRows(io: Io, registerPath: string): number {
  const registerText = textOf(io, registerPath);
  if (typeof registerText === "number") {
    return registerText;
  }
  const register = readRegister(registerText);
  const refused = problemsOf(io, [[registerPath, register]]);
  if (refused !== 0) {
    return refused;
  }
  io.out(rowsText(register));
  return 0;
}

/** Whether `args` are `normalise` and its two arguments. */
function isNormalise(args: readonly string[]): args is readonly ["normalise", string, string] {
  return args.length === 3 && args[0] === "normalise";
}

/**
 * `normalise <register> <checkout>`: prints, for each finding whose disposition is
 * not in its form, the form its cells say ([`propose`]), the commits it names read from the
 * checkout's git, or why it has none; never writes the register, nor anything else. Exit 0
 * when it read it, 1 when it cannot or the register holds a problem, 2 for a usage error.
 */
function normalise(io: Io, registerPath: string, checkout: string): number {
  const registerText = textOf(io, registerPath);
  if (typeof registerText === "number") {
    return registerText;
  }
  const register = readRegister(registerText);
  const refused = problemsOf(io, [[registerPath, register]]);
  if (refused !== 0) {
    return refused;
  }
  // A checkout git cannot read would answer every hash as no commit; it is refused before any proposal.
  const repository = io.run("git", ["rev-parse", "--git-dir"], { cwd: checkout });
  if (repository.status !== 0) {
    return fail(io, `cannot read the git repository ${escaped(checkout, PRINTED)}: ${causeOf(repository)}`, 1);
  }
  const subjectOf = resolver(io, [checkout]);
  const proposals = register.rows.map((row) => [row, propose(row, subjectOf)] as const);
  const count = (kind: string): string => String(proposals.filter(([, proposal]) => proposal.kind === kind).length);
  const lines = proposals.flatMap(([row, proposal]) => {
    const at = `line ${String(row.line)} ${escaped(row.id, PRINTED)}: ${escaped(written(row.disposition), PRINTED)}`;
    switch (proposal.kind) {
      case "canonical":
        return [];
      case "rewrite":
        return [`${at} -> ${escaped(proposal.to, PRINTED)}`];
      case "none":
        return [`${at}: no proposal, ${proposal.why}`];
    }
  });
  io.out([`in its form ${count("canonical")}, proposed ${count("rewrite")}, left ${count("none")}`, ...lines].map((line) => `${line}\n`).join(""));
  return 0;
}

/**
 * `status <register> <roster> <checkout> <ref> [<checkout> <ref>]...`: reads a
 * review's register and the roster, and the subjects of each ref's history in its checkout,
 * then prints how many of its findings' rows (a part each, where a finding has several)
 * landed on one of them, are open, have no active owner among the open ones, were filed or rejected,
 * and each of them by that order. Reads the two files and git, and writes nothing.
 * Exit 0 when it read them, 1 when a file or the history cannot be read or holds a problem
 * (each on stdout, one summary on stderr), 2 for a usage error. `check`: [`check`];
 * `normalise`: [`normalise`].
 */
export function registersCommand(io: Io, invoked: string, args: readonly string[]): number {
  const bin = shellQuoted(invoked);
  const help = `(see: ${bin} --help)`;
  if (args.length === 1 && args[0] === "--help") {
    io.out(usage(bin));
    return 0;
  }
  const usageError = (): number => fail(io, `expected: status, check, tsv, normalise, rows, close, record, link, history or query, with its arguments ${help}`, 2);
  const [first] = args;
  if (isStoreCommand(first)) {
    return storeCommand(io, first, args.slice(1), help);
  }
  // Options follow the command's name; normalise takes none, so its arguments never open with one.
  const options = optionsOf(args.slice(1));
  if (typeof options === "string") {
    return fail(io, `${options} ${help}`, 2);
  }
  const refusedPaths = (paths: readonly string[]): number | undefined => {
    const refusal = paths.map(unusable).find((why) => why !== undefined);
    return refusal === undefined ? undefined : fail(io, `${refusal} ${help}`, 2);
  };
  if (isNormalise(args)) {
    return refusedPaths(args.slice(1)) ?? normalise(io, args[1], args[2]);
  }
  if (isRowsCommand(args)) {
    return refusedPaths(args.slice(1)) ?? printRows(io, args[1]);
  }
  const given = [...args.slice(0, 1), ...options.rest];
  const tsv = isTsv(given);
  if ((!tsv && !isRead(given)) || (options.closed && given[0] !== "check")) {
    return usageError();
  }
  const closing = given[0] === "close";
  const source = sourceError(options, closing);
  if (source !== undefined) {
    return fail(io, `${source} ${help}`, 2);
  }
  const [command, registerPath, rosterPath, ...rest] = tsv ? [given[0], ...given.slice(2)] : given;
  const histories = historiesOf(rest);
  const unused = refusedPaths([...options.boards.map((board) => board.checkout), ...(options.store === undefined ? [registerPath] : [options.store]), rosterPath, ...histories.map(([checkout]) => checkout)]);
  if (unused !== undefined) {
    return unused;
  }
  if (options.since !== undefined && !isDay(options.since)) {
    return fail(io, `--since ${escaped(options.since, PRINTED)} is not a date YYYY-MM-DD ${help}`, 2);
  }
  if (options.store !== undefined && !isReview(registerPath)) {
    return fail(io, `${escaped(registerPath, PRINTED)} is not a review's name, YYYY-MM-DD-<name> ${help}`, 2);
  }
  const since = options.since ?? "";
  const refs = histories.map(([, ref]) => ref).join(", ");
  const stored = options.store === undefined ? undefined : storedRegister(io, options.store, registerPath);
  if (typeof stored === "number") {
    return stored;
  }
  const register = stored === undefined ? registerAt(io, registerPath, options.rows) : stored.read;
  if (typeof register === "number") {
    return register;
  }
  const rosterText = textOf(io, rosterPath);
  if (typeof rosterText === "number") {
    return rosterText;
  }
  const named = stored?.file.path ?? registerPath;
  // The review a close closes: `close` alone, and only from a store, as `sourceError` requires.
  // Stryker disable next-line OptionalChaining: sourceError refuses close without --store ("close takes --store <dir> and --at", tested in store-command.test.ts), so stored is defined wherever closing is, and tsc refuses the mutant (stored is possibly undefined); equivalent.
  const closes = closing ? stored?.file : undefined;
  const roster = readRoster(rosterText);
  const refused = problemsOf(io, [
    [named, register],
    [rosterPath, roster],
  ]);
  if (refused !== 0) {
    return refused;
  }
  const boards = boardsOf(io, options.boards);
  if (typeof boards === "number") {
    return boards;
  }
  const read = landingsOf(io, histories, since);
  if (typeof read === "number") {
    return read;
  }
  const { landings, found } = read;
  const subjects = new Set(landings.keys());
  const strays = straysOf(register.rows, resolver(io, histories.map(([checkout]) => checkout)), found);
  if (command === "check" || command === "close") {
    const checked = check(io, register, { roster: roster.owners, subjects, boards, refs, closed: options.closed || closing, found, since, strays }, { bin, register: named, checkout: given[3], rows: options.rows || stored !== undefined });
    return checked !== 0 || closes === undefined ? checked : closeReview(io, closes, String(options.at));
  }
  const status = statusOf(register.rows, roster.owners, subjects, boards, found, strays);
  const lines = tsv ? tsvLines(given[1], register.rows, status, landings) : statusLines(status, roster.owners, refs, boards, since, strays);
  io.out(lines.map((line) => `${line}\n`).join(""));
  return 0;
}
