/**
 * The commands of the store: `record` (a register's findings into the store), `link` (a finding
 * the same as one of an earlier review), `history` (a finding's events), `query` (the
 * findings' current state) and `export` (that state in a format). The store is the one thing the tool writes, and only these commands
 * (`record`, `link`, and `close` in `registers/command.ts`) write it.
 */

import { escaped, holdsUnshown } from "../escaped.ts";
import { fail, READ_LIMITS, unreadCause, type Io } from "../io.ts";
import { PRINTED, readRegister, type RegisterRead, type Row } from "../registers/read.ts";
import { readRows, rowJson } from "../registers/rows.ts";
import { written } from "../registers/status.ts";
import { tsvField } from "../registers/tsv.ts";
import { eventsText, isArea, isFinding, isReview, isTime, reviewOf, type Event } from "./events.ts";
import { exported, FORMATS, isFormat, recordsOf, type Filters } from "./export.ts";
import { presentRows, stateOf, type Finding, type ReviewState } from "./state.ts";
import { MARKER, MARKER_TEXT, readStore, reviewPath, type ReviewFile } from "./tree.ts";

/** The store commands' names. */
export const STORE_COMMANDS = ["record", "link", "history", "query", "export"] as const;

/** One of the store commands. */
export type StoreCommand = (typeof STORE_COMMANDS)[number];

/** Whether a text names a store command. */
export function isStoreCommand(name: string | undefined): name is StoreCommand {
  return STORE_COMMANDS.some((command) => command === name);
}

/** The usage lines of the store commands, the tool named as `bin` runs it. */
export function storeUsage(bin: string): readonly string[] {
  return [
    `       ${bin} record --store <dir> --at <YYYY-MM-DDTHH:MM:SSZ> [--rows] [--accept-absent] <area> <review> <register>`,
    `       ${bin} link --store <dir> --at <YYYY-MM-DDTHH:MM:SSZ> <finding> <finding of an earlier review>`,
    `       ${bin} history --store <dir> <finding>`,
    `       ${bin} query --store <dir> [--area <area>] [--review <review>] [--state <state>] [--owner <owner>]`,
    `       ${bin} export --store <dir> --format <${FORMATS.join("|")}> [--area <area>] [--review <review>] [--state <state>] [--owner <owner>]`,
  ];
}

/** The options each store command takes: those that carry a value, and the flags. */
const TAKES: Readonly<Record<StoreCommand, { readonly values: readonly string[]; readonly flags: readonly string[] }>> = {
  record: { values: ["--store", "--at"], flags: ["--rows", "--accept-absent"] },
  link: { values: ["--store", "--at"], flags: [] },
  history: { values: ["--store"], flags: [] },
  query: { values: ["--store", "--area", "--review", "--state", "--owner"], flags: [] },
  export: { values: ["--store", "--format", "--area", "--review", "--state", "--owner"], flags: [] },
};

/** The arguments each store command takes after its options. */
const ARITY: Readonly<Record<StoreCommand, number>> = { record: 3, link: 2, history: 1, query: 0, export: 0 };

/** A store command's options and the arguments after them. */
interface Parsed {
  /** The store, given by `--store`. */
  readonly store: string;
  /** The time given by `--at`, or the empty text for a command that takes none. */
  readonly at: string;
  /** Each option given a value, by its name. */
  readonly values: ReadonlyMap<string, string>;
  /** Each flag given. */
  readonly flags: ReadonlySet<string>;
  /** The arguments after the options. */
  readonly rest: readonly string[];
}

/** A store command's options, or why they are not in its form: unknown, given twice, short of a value, `--store` missing, or a count of arguments not the command's. */
function parsedOf(command: StoreCommand, args: readonly string[]): Parsed | string {
  const { values: valued, flags: flagged } = TAKES[command];
  const values = new Map<string, string>();
  const flags = new Set<string>();
  let at = 0;
  for (let option = args[at]; option?.startsWith("--") === true; option = args[at]) {
    if (values.has(option) || flags.has(option)) {
      return `${option} given twice`;
    }
    if (flagged.includes(option)) {
      flags.add(option);
      at += 1;
    } else if (valued.includes(option)) {
      const value = args[at + 1];
      if (value === undefined) {
        return `${option} takes a value`;
      }
      values.set(option, value);
      at += 2;
    } else {
      return `${command} takes no option ${escaped(option, PRINTED)}`;
    }
  }
  const rest = args.slice(at);
  const store = values.get("--store");
  if (store === undefined) {
    return `${command} takes --store <dir>`;
  }
  if (valued.includes("--format") && !values.has("--format")) {
    return `${command} takes --format <${FORMATS.join("|")}>`;
  }
  const time = values.get("--at");
  if (valued.includes("--at") && time === undefined) {
    return `${command} takes --at <YYYY-MM-DDTHH:MM:SSZ>, the time it records, as \`date -u +%FT%TZ\` prints it`;
  }
  return rest.length === ARITY[command] ? { store, at: time ?? "", values, flags, rest } : `${command} takes ${String(ARITY[command])} argument(s) after its options, not ${String(rest.length)}`;
}

/** Why a path given cannot be used as given, or `undefined`: absolute, and holding no character `shown` writes as its code. */
function unusable(path: string): string | undefined {
  if (holdsUnshown(path)) {
    return `${escaped(path, PRINTED)} holds a control, format or separator character`;
  }
  return path.startsWith("/") ? undefined : `${escaped(path, PRINTED)} is not an absolute path`;
}

/** A value of a store command checked against its form, or why it is not in it. */
function formError(parsed: Parsed): string | undefined {
  const at = parsed.values.get("--at");
  const area = parsed.values.get("--area");
  const review = parsed.values.get("--review");
  const state = parsed.values.get("--state");
  return (
    unusable(parsed.store) ??
    (at === undefined || isTime(at) ? undefined : `--at ${escaped(at, PRINTED)} is not a time YYYY-MM-DDTHH:MM:SSZ`) ??
    (area === undefined || isArea(area) ? undefined : `--area ${escaped(area, PRINTED)} is not an area's name, lower-case letters, digits and hyphens`) ??
    (review === undefined || isReview(review) ? undefined : `--review ${escaped(review, PRINTED)} is not a review's name, YYYY-MM-DD-<name>`) ??
    (state === undefined || STATES.some((one) => one === state) ? undefined : `--state ${escaped(state, PRINTED)} is not one of ${STATES.join(", ")}`)
  );
}

/** The states a query filters by: a disposition's kind, or absent. */
const STATES = ["open", "commit", "step", "rejected", "waits", "unread", "absent"] as const;

/** Prints each problem of the store and the summary; the exit code. */
function refusedStore(io: Io, store: string, problems: readonly string[]): number {
  io.out(problems.map((problem) => `${problem}\n`).join(""));
  return fail(io, `${String(problems.length)} problem(s) in the store ${escaped(store, PRINTED)}, listed above`, 1);
}

/** The store's review files, or the exit code of the error: a store not yet begun is refused, since only `record` begins one. */
function storeFiles(io: Io, store: string): readonly ReviewFile[] | number {
  const read = readStore(io, store);
  switch (read.kind) {
    case "read":
      return read.files;
    case "fresh":
      return fail(io, `${escaped(store, PRINTED)} is not a store: no ${MARKER}; record begins one`, 1);
    case "refused":
      return refusedStore(io, store, read.problems);
  }
}

/** Whether two findings' rows are the same, field for field. */
function sameParts(one: readonly Row[], other: readonly Row[]): boolean {
  return JSON.stringify(one.map(rowJson)) === JSON.stringify(other.map(rowJson));
}

/** A register's rows grouped by id, in the register's order: an id's adjacent rows are one finding's parts. */
function byId(rows: readonly Row[]): ReadonlyMap<string, readonly Row[]> {
  const ids = new Map<string, Row[]>();
  for (const row of rows) {
    const parts = ids.get(row.id) ?? [];
    parts.push(row);
    ids.set(row.id, parts);
  }
  return ids;
}

/** Writes a review's file whole; the exit code of the error, or 0. */
function writeFile(io: Io, path: string, events: readonly Event[]): number {
  const refused = io.write(path, eventsText(events));
  return refused === undefined ? 0 : fail(io, `cannot write ${escaped(path, PRINTED)}: ${refused.kind === "denied" ? "permission denied" : `the system said ${escaped(refused.code, 40)}`}`, 1);
}

/** Why the time given cannot follow a review's events, or `undefined`. */
function beforeLast(at: string, state: ReviewState): string | undefined {
  return at < state.time ? `--at ${at} is before the review's last event, at ${state.time}` : undefined;
}

/**
 * `record --store <dir> --at <time> [--rows] [--accept-absent] <area> <review> <register>`:
 * reads a register (or a rows file, `--rows`), refusing it on any problem as `check` does, then
 * appends to the review's file one event per finding that is new, changed or returned (its rows
 * whole), and one per finding the register no longer holds (`absent`), after a reopening when the
 * review was closed; writes nothing when nothing changed. Refuses a store it cannot read, a
 * review kept in another area, a time before the review's last event, and, unless
 * `--accept-absent`, a read that would make more than half of the review's present findings
 * absent, which is usually a file emptied or misread. Begins a store in a directory missing or
 * empty. Exit 0 when recorded, 1 when refused, 2 for a usage error.
 */
function record(io: Io, parsed: Parsed, help: string): number {
  const area = String(parsed.rest[0]);
  const review = String(parsed.rest[1]);
  const registerPath = String(parsed.rest[2]);
  const { store, at } = parsed;
  const usage = !isArea(area) ? `${escaped(area, PRINTED)} is not an area's name, lower-case letters, digits and hyphens` : !isReview(review) ? `${escaped(review, PRINTED)} is not a review's name, YYYY-MM-DD-<name>` : unusable(registerPath);
  if (usage !== undefined) {
    return fail(io, `${usage} ${help}`, 2);
  }
  const rows = parsed.flags.has("--rows");
  const text = io.read(registerPath, rows ? READ_LIMITS.rows : READ_LIMITS.text);
  if (text.kind !== "text") {
    return fail(io, `cannot read ${escaped(registerPath, PRINTED)}: ${unreadCause(text)}`, 1);
  }
  const register: RegisterRead = rows ? readRows(text.text) : readRegister(text.text);
  if (register.problems.length > 0) {
    io.out(register.problems.map((problem) => `${escaped(registerPath, PRINTED)}: ${problem}\n`).join(""));
    return fail(io, `${String(register.problems.length)} problem(s) in ${escaped(registerPath, PRINTED)}, listed above`, 1);
  }
  const read = readStore(io, store);
  if (read.kind === "refused") {
    return refusedStore(io, store, read.problems);
  }
  const files = read.kind === "read" ? read.files : [];
  const kept = files.find((file) => file.review === review);
  if (kept !== undefined && kept.area !== area) {
    return fail(io, `the review ${review} is kept in the area ${kept.area}, not ${area}`, 1);
  }
  const state = stateOf(kept?.events ?? []);
  const late = beforeLast(at, state);
  if (late !== undefined) {
    return fail(io, late, 1);
  }
  const ids = byId(register.rows);
  const known = new Map(state.findings.map((finding) => [finding.finding, finding] as const));
  const changes = [...ids].flatMap(([id, parts]): Event[] => {
    const finding = `${review}/${id}`;
    const before = known.get(finding);
    return before !== undefined && !before.absent && sameParts(before.parts, parts) ? [] : [{ finding, n: (before?.n ?? 0) + 1, time: at, kind: "row", parts }];
  });
  const absent = state.findings.filter((finding) => !finding.absent && !ids.has(finding.finding.slice(review.length + 1))).map((finding): Event => ({ finding: finding.finding, n: finding.n + 1, time: at, kind: "absent" }));
  const present = state.findings.filter((finding) => !finding.absent).length;
  if (absent.length * 2 > present && !parsed.flags.has("--accept-absent")) {
    return fail(io, `${String(absent.length)} of the review's ${String(present)} findings would be absent: refused, as a file emptied or misread would do it; give --accept-absent if they were taken out ${help}`, 1);
  }
  const events = [...changes, ...absent];
  const added = changes.filter((event) => event.n === 1).length;
  const summary = `record: ${review}: ${String(added)} new, ${String(changes.length - added)} changed, ${String(absent.length)} absent\n`;
  if (events.length === 0) {
    io.out(summary);
    return 0;
  }
  const reopened: readonly Event[] = state.closed ? [{ finding: review, n: state.n + 1, time: at, kind: "reopened" }] : [];
  const begun = read.kind === "fresh" ? io.write(`${store}/${MARKER}`, MARKER_TEXT) : undefined;
  if (begun !== undefined) {
    return fail(io, `cannot begin the store ${escaped(store, PRINTED)}: ${begun.kind === "denied" ? "permission denied" : `the system said ${escaped(begun.code, 40)}`}`, 1);
  }
  const code = writeFile(io, reviewPath(store, area, review), [...(kept?.events ?? []), ...reopened, ...events]);
  if (code === 0) {
    io.out(summary);
  }
  return code;
}

/** The file holding a finding's review, or the exit code of the error naming the finding. */
function fileOf(io: Io, files: readonly ReviewFile[], finding: string, help: string): ReviewFile | number {
  if (!isFinding(finding)) {
    return fail(io, `${escaped(finding, PRINTED)} is not a finding's id, <review>/<row id> ${help}`, 2);
  }
  const file = files.find((one) => one.review === reviewOf(finding));
  return file ?? fail(io, `no review ${reviewOf(finding)} in the store`, 1);
}

/** A finding of the store as its events leave it, or `undefined` when its review holds none of that id. */
function findingIn(file: ReviewFile, finding: string): Finding | undefined {
  return stateOf(file.events).findings.find((one) => one.finding === finding);
}

/**
 * `link --store <dir> --at <time> <finding> <earlier finding>`: says a finding is the same as one
 * of an earlier review, appending a `same-as` event to the later one's; a link is written by a
 * person, never guessed. Refuses a finding not in the store, a review not earlier than the
 * finding's (by its day, then its name), a link already written, and a time before the review's
 * last event. Exit 0 when linked, 1 when refused, 2 for a usage error.
 */
function link(io: Io, parsed: Parsed, help: string): number {
  const finding = String(parsed.rest[0]);
  const earlier = String(parsed.rest[1]);
  const { at } = parsed;
  const files = storeFiles(io, parsed.store);
  if (typeof files === "number") {
    return files;
  }
  const file = fileOf(io, files, finding, help);
  if (typeof file === "number") {
    return file;
  }
  const other = fileOf(io, files, earlier, help);
  if (typeof other === "number") {
    return other;
  }
  const later = findingIn(file, finding);
  if (later === undefined || findingIn(other, earlier) === undefined) {
    return fail(io, `no finding ${escaped(later === undefined ? finding : earlier, PRINTED)} in the store`, 1);
  }
  if (other.review >= file.review) {
    return fail(io, `${other.review} is not a review earlier than ${file.review}: a link goes from a finding to one of an earlier review`, 1);
  }
  if (later.sameAs.includes(earlier)) {
    return fail(io, `${escaped(finding, PRINTED)} is already linked to ${escaped(earlier, PRINTED)}`, 1);
  }
  const late = beforeLast(at, stateOf(file.events));
  if (late !== undefined) {
    return fail(io, late, 1);
  }
  const code = writeFile(io, file.path, [...file.events, { finding, n: later.n + 1, time: at, kind: "same-as", of: earlier }]);
  if (code === 0) {
    io.out(`link: ${escaped(finding, PRINTED)} is the same as ${escaped(earlier, PRINTED)}\n`);
  }
  return code;
}

/** What an event says, as `history` prints it: its parts' owners and dispositions, or the finding it links to. */
function said(event: Event): string {
  switch (event.kind) {
    case "row":
      return event.parts.map((part) => `line ${String(part.line)} ${part.owner ?? "(no owner)"}: ${written(part.disposition)}`).join("; ");
    case "same-as":
      return event.of;
    case "absent":
    case "closed":
    case "reopened":
      return "";
  }
}

/** The order `history` prints events in: by time, then a finding's before its review's own, then by number. */
function inTime(review: string): (one: Event, other: Event) => number {
  return (one, other) => {
    if (one.time !== other.time) {
      return one.time < other.time ? -1 : 1;
    }
    const owns = Number(one.finding === review) - Number(other.finding === review);
    return owns === 0 ? one.n - other.n : owns;
  };
}

/**
 * `history --store <dir> <finding>`: prints a header, then each event of the finding and of its
 * review's own (closed, reopened), in time then number, as TSV: number, time, kind and what it
 * says, each field escaped as `tsv` escapes one. Exit 0 when it printed, 1 when the store or the
 * finding cannot be read, 2 for a usage error.
 */
function history(io: Io, parsed: Parsed, help: string): number {
  const finding = String(parsed.rest[0]);
  const files = storeFiles(io, parsed.store);
  if (typeof files === "number") {
    return files;
  }
  const file = fileOf(io, files, finding, help);
  if (typeof file === "number") {
    return file;
  }
  if (findingIn(file, finding) === undefined) {
    return fail(io, `no finding ${escaped(finding, PRINTED)} in the store`, 1);
  }
  const events = file.events.filter((event) => event.finding === finding || event.finding === file.review).toSorted(inTime(file.review));
  const lines = events.map((event) => [event.finding === file.review ? "review" : String(event.n), event.time, event.kind, said(event)].map(tsvField).join("\t"));
  io.out(["n\ttime\tkind\twhat", ...lines].map((line) => `${line}\n`).join(""));
  return 0;
}

/** The filters given to a query or an export. */
function filtersOf(parsed: Parsed): Filters {
  return { area: parsed.values.get("--area"), review: parsed.values.get("--review"), state: parsed.values.get("--state"), owner: parsed.values.get("--owner") };
}

/**
 * `query --store <dir> [--area <area>] [--review <review>] [--state <state>] [--owner <owner>]`:
 * prints a header, then one TSV line per part of each finding that matches every filter given,
 * by area, review and line (`recordsOf`): its id, area, review, line, state (its disposition's
 * kind, or absent), owner, disposition as written, whether its review is closed, and its last
 * event's time. The state is what the store holds, as a person decided it; whether a commit
 * landed is git's to say, through `check`. Exit 0 when it printed, 1 when the store cannot be
 * read, 2 for a usage error.
 */
function query(io: Io, parsed: Parsed): number {
  const files = storeFiles(io, parsed.store);
  if (typeof files === "number") {
    return files;
  }
  const lines = recordsOf(files, filtersOf(parsed)).map((one) => [one.finding, one.area, one.review, String(one.line), one.state, one.owner ?? "", one.disposition, one.reviewClosed ? "closed" : "", one.time].map(tsvField).join("\t"));
  io.out(["finding\tarea\treview\tline\tstate\towner\tdisposition\treview closed\ttime", ...lines].map((line) => `${line}\n`).join(""));
  return 0;
}

/**
 * `export --store <dir> --format <format> [filters]`: prints the records a query with the same
 * filters selects, every field of them, in the format named (`exported`). Writes nothing. Exit 0
 * when it printed, 1 when the store cannot be read, 2 for a usage error.
 */
function exportOf(io: Io, parsed: Parsed, help: string): number {
  const files = storeFiles(io, parsed.store);
  if (typeof files === "number") {
    return files;
  }
  const format = String(parsed.values.get("--format"));
  if (!isFormat(format)) {
    return fail(io, `--format ${escaped(format, PRINTED)} is not one of ${FORMATS.join(", ")} ${help}`, 2);
  }
  io.out(exported(recordsOf(files, filtersOf(parsed)), format));
  return 0;
}

/** A stored review's rows as `check` reads a register, or the exit code of the error: its findings the register still held. */
export function storedRegister(io: Io, store: string, review: string): { readonly read: RegisterRead; readonly file: ReviewFile } | number {
  const files = storeFiles(io, store);
  if (typeof files === "number") {
    return files;
  }
  const file = files.find((one) => one.review === review);
  if (file === undefined) {
    return fail(io, `no review ${escaped(review, PRINTED)} in the store`, 1);
  }
  return { read: { rows: presentRows(stateOf(file.events)), problems: [], skipped: [] }, file };
}

/** Closes a stored review: appends its `closed` event, once `check --closed` passed on it. The exit code. */
export function closeReview(io: Io, file: ReviewFile, at: string): number {
  const state = stateOf(file.events);
  if (state.closed) {
    return fail(io, `the review ${file.review} is closed already`, 1);
  }
  const late = beforeLast(at, state);
  if (late !== undefined) {
    return fail(io, late, 1);
  }
  const code = writeFile(io, file.path, [...file.events, { finding: file.review, n: state.n + 1, time: at, kind: "closed" }]);
  if (code === 0) {
    io.out(`close: ${file.review} closed\n`);
  }
  return code;
}

/** Runs a store command: its options checked, then the command. The exit code. */
export function storeCommand(io: Io, command: StoreCommand, args: readonly string[], help: string): number {
  const parsed = parsedOf(command, args);
  if (typeof parsed === "string") {
    return fail(io, `${parsed} ${help}`, 2);
  }
  const wrong = formError(parsed);
  if (wrong !== undefined) {
    return fail(io, `${wrong} ${help}`, 2);
  }
  switch (command) {
    case "record":
      return record(io, parsed, help);
    case "link":
      return link(io, parsed, help);
    case "history":
      return history(io, parsed, help);
    case "query":
      return query(io, parsed);
    case "export":
      return exportOf(io, parsed, help);
  }
}
