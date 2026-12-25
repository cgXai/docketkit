/**
 * Canonical rows: the one input shape every check reads, written as JSON Lines. A register's
 * Markdown reader is one adapter that writes them (`rowsText`); any other format reaches the
 * checks by writing them too, and `readRows` is the boundary that holds every such file to the
 * shape, refusing what it cannot read rather than guess. A row read back is exactly the row the
 * register reads (the reader-equivalence law, held by the tests).
 */

import { escaped } from "../escaped.ts";
import { parseDisposition, PRINTED, type Disposition, type RegisterRead, type Row } from "./read.ts";
import { written } from "./status.ts";

/** The name a rows file's header gives its format. */
export const ROWS_FORMAT = "docketkit-rows";

/** The one version of the format this tool reads and writes. */
export const ROWS_VERSION = 1;

/** The keys of a row, in the order `rowsText` writes them. */
const ROW_KEYS = ["id", "line", "owner", "disposition", "commits", "after", "beside"] as const;

/** The keys of the header, in the order `rowsText` writes them. */
const HEADER_KEYS = ["format", "version", "skipped"] as const;

/** Untrusted text of a rows file, as a problem quotes it: bounded, then escaped. */
function quoted(text: string): string {
  return escaped(text, PRINTED);
}

/** A disposition as JSON, its keys in a fixed order. */
function dispositionJson(disposition: Disposition): Readonly<Record<string, unknown>> {
  switch (disposition.kind) {
    case "open":
      return { kind: "open" };
    case "commit":
      return { kind: "commit", subject: disposition.subject };
    case "step":
      return { kind: "step", card: disposition.card, step: disposition.step, ...(disposition.quote === undefined ? {} : { quote: disposition.quote }) };
    case "rejected":
      return { kind: "rejected", reason: disposition.reason };
    case "waits":
      return { kind: "waits", what: disposition.what };
    case "unread":
      return { kind: "unread", text: disposition.text };
  }
}

/** One row as JSON, its keys in `ROW_KEYS`' order, an owner left out written `null`. */
export function rowJson(row: Row): Readonly<Record<string, unknown>> {
  return { id: row.id, line: row.line, owner: row.owner ?? null, disposition: dispositionJson(row.disposition), commits: row.commits, after: row.after, beside: row.beside };
}

/** One row as a line of JSON. */
function rowLine(row: Row): string {
  return JSON.stringify(rowJson(row));
}

/** The rows file of a register read: its header, then one line per row, each line ending with a newline. */
export function rowsText(read: Pick<RegisterRead, "rows" | "skipped">): string {
  const header = JSON.stringify({ format: ROWS_FORMAT, version: ROWS_VERSION, skipped: read.skipped });
  return [header, ...read.rows.map(rowLine)].map((line) => `${line}\n`).join("");
}

/** A JSON object: not an array, not null. */
export type JsonObject = Readonly<Record<string, unknown>>;

/** Whether a value parsed from JSON is an object, not an array and not null. */
export function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A line's JSON value, or `undefined` when it is not JSON. */
export function parsed(line: string): { readonly value: unknown } | undefined {
  try {
    const value: unknown = JSON.parse(line);
    return { value };
  } catch {
    // Not JSON: told below.
  }
  return undefined;
}

/** Whether a value is a whole number from 1, as a line number is. */
function isLine(value: unknown): value is number {
  // `Number.isSafeInteger` holds of numbers alone.
  return Number.isSafeInteger(value) && Number(value) >= 1;
}

/** Whether a value is a list of texts. */
function isTexts(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

/** Whether an object holds exactly these keys, in any order. */
function holdsExactly(object: JsonObject, keys: readonly string[]): boolean {
  const own = Object.keys(object);
  return own.length === keys.length && keys.every((key) => Object.hasOwn(object, key));
}

/** The skipped lines of a header, or why the header is refused. */
function headerOf(value: unknown): readonly number[] | string {
  if (!isObject(value)) {
    return "not an object";
  }
  if (!holdsExactly(value, HEADER_KEYS)) {
    return "the header holds format, version and skipped, no other key";
  }
  if (value["format"] !== ROWS_FORMAT) {
    return `not a rows file: its format is not ${ROWS_FORMAT}`;
  }
  if (value["version"] !== ROWS_VERSION) {
    return `version ${quoted(JSON.stringify(value["version"]))}, where this tool reads version ${String(ROWS_VERSION)}`;
  }
  const skipped = value["skipped"];
  return isIncreasingLines(skipped) ? skipped : "skipped is not a list of lines from 1, increasing";
}

/** Whether a value is a list of line numbers, each after the one before it. */
function isIncreasingLines(value: unknown): value is readonly number[] {
  return Array.isArray(value) && value.every((line: unknown, index) => isLine(line) && (index === 0 || line > Number(value[index - 1])));
}

/** The words of a kind's fields, as a refusal names them. */
const KIND_FIELDS: Readonly<Record<Disposition["kind"], string>> = {
  open: "kind alone",
  commit: "kind and subject, a text",
  step: "kind, card and step, numbers, and may hold quote, a text",
  rejected: "kind and reason, a text",
  waits: "kind and what, a text",
  unread: "kind and text, a text",
};

/** Whether a text is one of the kinds of a disposition. */
function isKind(kind: unknown): kind is Disposition["kind"] {
  return typeof kind === "string" && Object.hasOwn(KIND_FIELDS, kind);
}

/** A disposition built from its object, its fields of their types, or `undefined` when they are not its kind's. */
function built(kind: Disposition["kind"], object: JsonObject): Disposition | undefined {
  const text = (key: string): string | undefined => {
    const value = object[key];
    return holdsExactly(object, ["kind", key]) && typeof value === "string" ? value : undefined;
  };
  switch (kind) {
    case "open":
      return holdsExactly(object, ["kind"]) ? { kind } : undefined;
    case "step": {
      const { card, step, quote } = object;
      const keys = quote === undefined ? ["kind", "card", "step"] : ["kind", "card", "step", "quote"];
      if (!holdsExactly(object, keys) || typeof card !== "number" || typeof step !== "number" || !(quote === undefined || typeof quote === "string")) {
        return undefined;
      }
      return { kind, card, step, ...(quote === undefined ? {} : { quote }) };
    }
    case "commit": {
      const subject = text("subject");
      return subject === undefined ? undefined : { kind, subject };
    }
    case "rejected": {
      const reason = text("reason");
      return reason === undefined ? undefined : { kind, reason };
    }
    case "waits": {
      const what = text("what");
      return what === undefined ? undefined : { kind, what };
    }
    case "unread": {
      const words = text("text");
      return words === undefined ? undefined : { kind, text: words };
    }
  }
}

/**
 * A row's disposition, or why it is refused: of no kind, holding other fields than its kind's,
 * or not one a register can write as it is: a disposition whose written form the register's
 * reader reads otherwise, or an unread text that is in a form.
 */
function dispositionOf(value: unknown): Disposition | string {
  if (!isObject(value) || !isKind(value["kind"])) {
    return "the disposition is not an object with a kind open, commit, step, rejected, waits or unread";
  }
  const kind = value["kind"];
  const disposition = built(kind, value);
  if (disposition === undefined) {
    return `the disposition ${kind} holds ${KIND_FIELDS[kind]}`;
  }
  if (disposition.kind === "unread") {
    return parseDisposition(disposition.text).kind === "unread" ? disposition : `an unread disposition written in a form (${quoted(disposition.text)}): write it as its kind`;
  }
  const form = written(disposition);
  return JSON.stringify(dispositionJson(parseDisposition(form))) === JSON.stringify(dispositionJson(disposition)) ? disposition : `the disposition is not as a register writes it (${quoted(form)})`;
}

/** A row built from its object, or why it is refused: a key unknown or missing, or a field not of its type. */
export function rowOf(value: unknown): Row | string {
  if (!isObject(value)) {
    return "not an object";
  }
  const stray = Object.keys(value).find((key) => !ROW_KEYS.some((known) => known === key));
  if (stray !== undefined) {
    return `unknown key ${quoted(stray)}`;
  }
  const missing = ROW_KEYS.find((key) => !Object.hasOwn(value, key));
  if (missing !== undefined) {
    return `no ${missing}`;
  }
  const { id, line, owner, commits, after, beside } = value;
  if (typeof id !== "string" || id === "") {
    return "id is not a text, not empty";
  }
  if (!isLine(line)) {
    return "line is not a whole number from 1";
  }
  if (!(owner === null || (typeof owner === "string" && owner !== ""))) {
    return "owner is not null or a text, not empty";
  }
  if (!isTexts(commits)) {
    return "commits is not a list of texts";
  }
  if (!isTexts(after)) {
    return "after is not a list of texts";
  }
  if (!isTexts(beside)) {
    return "beside is not a list of texts";
  }
  const disposition = dispositionOf(value["disposition"]);
  if (typeof disposition === "string") {
    return disposition;
  }
  return { id, line, owner: owner ?? undefined, disposition, commits, after, beside };
}

/**
 * A rows file read: its header, then each row, every problem said on the line of the file it is
 * on. Refuses an empty file, a header of another format or version or other keys, a carriage
 * return, an empty line, a last line without its newline, a line that is not JSON, a row with a
 * key unknown or missing or a field not of its type, a disposition no register can write as it
 * is, a row whose line is not after the row's before it, an id given again apart from its rows
 * (as a register refuses one), and a file with no row. A header refused reads no row after it.
 * Duplicate keys in one object are read as `JSON.parse` reads them, the last one kept.
 */
export function readRows(text: string): RegisterRead {
  if (text === "") {
    return { rows: [], problems: ["line 1: no header"], skipped: [] };
  }
  const lines = text.split("\n");
  // A file ending with its newline splits into its lines and one empty string after them.
  const last = lines.pop();
  // Each problem with the number of its line, so that they are said in the file's order.
  const problems: { readonly line: number; readonly text: string }[] = [];
  if (last !== "") {
    problems.push({ line: lines.length + 1, text: "no newline at its end" });
    lines.push(String(last));
  }
  const shaped = lines.map((line, index): { readonly value: unknown } | undefined => {
    const problem = line.includes("\r") ? "a carriage return" : line === "" ? "an empty line" : undefined;
    if (problem !== undefined) {
      problems.push({ line: index + 1, text: problem });
      return undefined;
    }
    const value = parsed(line);
    if (value === undefined) {
      problems.push({ line: index + 1, text: "not JSON" });
    }
    return value;
  });
  const said = (): readonly string[] => problems.toSorted((one, other) => one.line - other.line).map((problem) => `line ${String(problem.line)}: ${problem.text}`);
  const [header, ...entries] = shaped;
  if (header === undefined) {
    return { rows: [], problems: said(), skipped: [] };
  }
  const skipped = headerOf(header.value);
  if (typeof skipped === "string") {
    problems.push({ line: 1, text: skipped });
    return { rows: [], problems: said(), skipped: [] };
  }
  const rows: Row[] = [];
  const seen = new Map<string, number>();
  let previous: string | undefined;
  for (const [offset, entry] of entries.entries()) {
    const line = offset + 2;
    if (entry === undefined) {
      continue;
    }
    const row = rowOf(entry.value);
    if (typeof row === "string") {
      problems.push({ line, text: row });
      continue;
    }
    // A line is a whole number from 1, so that the first row follows 0.
    const before = rows.at(-1)?.line ?? 0;
    const earlier = seen.get(row.id);
    if (row.line <= before) {
      problems.push({ line, text: `its line ${String(row.line)} is not after ${String(before)}` });
    } else if (earlier !== undefined && row.id !== previous) {
      problems.push({ line, text: `${quoted(row.id)} already on line ${String(earlier)}, apart from its rows` });
    } else {
      seen.set(row.id, earlier ?? line);
      previous = row.id;
      rows.push(row);
    }
  }
  return { rows, problems: rows.length === 0 && problems.length === 0 ? ["no row after the header"] : said(), skipped };
}
