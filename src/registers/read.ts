/**
 * The readers of a review's register (a `REGISTER.md`, one per review) and of the roster of
 * owners (`ROSTER.md`): pure functions of their text, which refuse what they cannot read
 * rather than guess.
 */

import { escaped } from "../escaped.ts";
import { plainOf, saysDeferred, saysNotLanded } from "./caution.ts";

/**
 * What became of a finding, in the one form each disposition is written in. Only a commit
 * names a subject; every other kind holds none (`subject` absent), so that a lookup by subject
 * needs no test of the kind.
 */
export type Disposition =
  /** Nothing decided or done yet: `open`. */
  | { readonly kind: "open"; readonly subject?: undefined; readonly card?: undefined; readonly step?: undefined; readonly quote?: undefined }
  /** Fixed by the commit of that subject: `commit <subject>`. */
  | { readonly kind: "commit"; readonly subject: string; readonly card?: undefined; readonly step?: undefined; readonly quote?: undefined }
  /** Filed as a board step: `step #<card> <step>`, then the step's opening words quoted, `"<words>"`, which a cell may quote instead. */
  | { readonly kind: "step"; readonly card: number; readonly step: number; readonly quote?: string; readonly subject?: undefined }
  /** Decided against: `rejected: <reason>`. */
  | { readonly kind: "rejected"; readonly reason: string; readonly subject?: undefined; readonly card?: undefined; readonly step?: undefined; readonly quote?: undefined }
  /** Decided, waiting on something named: `waits: <what>`. */
  | { readonly kind: "waits"; readonly what: string; readonly subject?: undefined; readonly card?: undefined; readonly step?: undefined; readonly quote?: undefined }
  /** Any other text, kept as written, the empty cell included. */
  | { readonly kind: "unread"; readonly text: string; readonly subject?: undefined; readonly card?: undefined; readonly step?: undefined; readonly quote?: undefined };

/** One finding of a register. */
export interface Row {
  /** Its id, as the register writes it. */
  readonly id: string;
  /** Its line in the register, from 1. */
  readonly line: number;
  /** The owner of its fix, or `undefined` when the register names none. */
  readonly owner: string | undefined;
  /** What became of it. */
  readonly disposition: Disposition;
  /** The cells of its columns headed `Commit`, `Commits`, `Fix commit` or `Fix commits` alone (case ignored), wherever they stand, never a column of prose that names a commit among other things: the only cells besides its disposition a fix's commit is read from. */
  readonly commits: readonly string[];
  /** The cells right of its disposition, where a register may write what the disposition cites; its Id and Owner cells apart. */
  readonly after: readonly string[];
  /** Every cell but its Id, its Owner and its disposition, left of the disposition or right of it, in the table's order: what a person reads beside the disposition. */
  readonly beside: readonly string[];
}

/** A register as read: its rows, and every problem that kept a row out. */
export interface RegisterRead {
  /** The findings read, in the register's order. */
  readonly rows: readonly Row[];
  /** One line per problem, `line <n>: …` where a line is at fault. */
  readonly problems: readonly string[];
  /** The line of each table read for no row and no problem: no Id and no Disposition column, no state not settled. */
  readonly skipped: readonly number[];
}

/** The longest untrusted text of a register or a roster a line prints, escaped (`escaped`). */
export const PRINTED = 200;

/** Untrusted text of a register or a roster, as a problem or a line quotes it: bounded, then escaped. */
function quoted(text: string): string {
  return escaped(text, PRINTED);
}

/** The state an owner has in the roster. */
export type OwnerState = "active" | "closed";

/** The roster as read: each owner's state, or none at all when anything is wrong. */
export interface RosterRead {
  /** Each owner by its name, empty when `problems` is not. */
  readonly owners: ReadonlyMap<string, OwnerState>;
  /** One line per problem. */
  readonly problems: readonly string[];
}

/** A step disposition: `step #<card> <step>`, each a positive integer of at most six digits, without a sign or a leading zero, so that it reads exactly as a number. */
const STEP = /^step #([1-9][0-9]{0,5}) ([1-9][0-9]{0,5})(?: "([^"]+)")?$/u;

/** The forms of a disposition that open with a word and carry a text, each with what it builds. */
const PREFIXED: readonly (readonly [string, (argument: string) => Disposition])[] = [
  ["commit ", (subject) => ({ kind: "commit", subject })],
  ["rejected: ", (reason) => ({ kind: "rejected", reason })],
  ["waits: ", (what) => ({ kind: "waits", what })],
];

/** The cell at `index` of a row as long as its header, so that the cell is always there. */
function cellAt(cells: readonly string[], index: number): string {
  // Stryker disable next-line StringLiteral: the slice holds one cell at most, and joining one item or none uses no separator; equivalent.
  return cells.slice(index, index + 1).join("");
}

/** The disposition a register's cell writes, or `unread` when it is in none of the forms. */
export function parseDisposition(text: string): Disposition {
  if (text === "open") {
    return { kind: "open" };
  }
  const step = STEP.exec(text);
  if (step !== null) {
    const [, card, number, quote] = step;
    return { kind: "step", card: Number(card), step: Number(number), ...(quote === undefined ? {} : { quote }) };
  }
  for (const [prefix, build] of PREFIXED) {
    const argument = text.slice(prefix.length);
    if (text.startsWith(prefix) && /^\S/u.test(argument)) {
      return build(argument);
    }
  }
  return { kind: "unread", text };
}

/** A line split at its unescaped pipes, as GFM splits a table's row. */
interface Split {
  /** The cells, trimmed, the outer pipes apart; `\\|` reads as `|`, every other backslash kept. */
  readonly cells: readonly string[];
  /** Whether the line ends with an unescaped pipe. */
  readonly closed: boolean;
}

/**
 * The pieces of a line: an escaped pipe, a pipe, or any other one character. A backslash before a
 * pipe escapes it whatever precedes it, as GitHub reads a table (`\\\\|` is a backslash and an
 * escaped pipe); every other backslash is the cell's own text.
 */
const PIECES = /\\\||\||[^|]/gu;

/** A line split at its pipes no backslash precedes. */
function split(line: string): Split {
  const text = line.trim();
  const pieces = Array.from(text.matchAll(PIECES), ([piece]) => piece);
  const cells: string[] = [];
  let cell = "";
  for (const piece of pieces) {
    if (piece === "|") {
      cells.push(cell.trim());
      cell = "";
    } else {
      cell += piece === "\\|" ? "|" : piece;
    }
  }
  cells.push(cell.trim());
  const closed = pieces.at(-1) === "|";
  const inner = text.startsWith("|") ? cells.slice(1) : cells;
  return { cells: closed ? inner.slice(0, -1) : inner, closed };
}

/** The cells of a table's row, trimmed, its outer pipes apart, an escaped pipe kept as `|`. */
export function cellsOf(line: string): readonly string[] {
  return split(line).cells;
}

/** A table of a Markdown text: its header's cells and line, and its rows with their lines. */
interface Table {
  /** The header's cells. */
  readonly header: readonly string[];
  /** The header's line, from 1. */
  readonly line: number;
  /** Each row's cells and line, and whether it ends with an unescaped pipe. */
  readonly rows: readonly TableRow[];
}

/** A row of a table: its cells, its line, and whether it ends with an unescaped pipe. */
interface TableRow {
  /** Its cells, trimmed, the outer pipes apart. */
  readonly cells: readonly string[];
  /** Its line, from 1. */
  readonly line: number;
  /** Whether it ends with an unescaped pipe. */
  readonly closed: boolean;
}

/** The tables of a text, and one problem for each line opening with a pipe that none of them reads. */
interface Tables {
  /** The tables, in the text's order. */
  readonly tables: readonly Table[];
  /** One line per problem, in the text's order. */
  readonly problems: readonly string[];
}

/** Whether a line holds a pipe no backslash precedes. */
function hasPipe(line: string): boolean {
  return Array.from(line.matchAll(PIECES), ([piece]) => piece).includes("|");
}

/** Whether a line is a delimiter row of `width` cells, as GFM reads one: a pipe in it, its outer pipes optional, each cell `:?-+:?`. */
function isDelimiter(line: string, width: number): boolean {
  const { cells } = split(line);
  return hasPipe(line) && cells.length === width && cells.every((cell) => /^:?-+:?$/u.test(cell));
}

/** Whether a line is the separator of a header of `width` cells opening with a pipe: a delimiter row, closed. */
function isSeparator(line: string, width: number): boolean {
  return split(line).closed && isDelimiter(line, width);
}

/**
 * A fence's line, as CommonMark reads one: at most three spaces, a run of three or more backticks
 * or tildes, then the rest of the line, up to a carriage return a CRLF line keeps.
 */
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)/u;

/** A fence's run and the rest of its line, or `undefined` for a line that opens no fence. */
function fenceOf(line: string): { readonly run: string; readonly info: string } | undefined {
  const match = FENCE.exec(line);
  return match === null ? undefined : { run: String(match[1]), info: String(match[2]) };
}

/**
 * A line that ends a table, as GFM reads one: blank, or opening a quote, a heading, a list item, a
 * thematic break (one character repeated, a CRLF line's carriage return allowed) or an HTML block
 * (`<` then a letter, `/`, `!` or `?`).
 */
const OPENS_A_BLOCK = /^\s*$|^ {0,3}(?:>|#{1,6}(?:\s|$)|[-*+](?:\s|$)|\d{1,9}[.)](?:\s|$)|([-*_])(?:[ \t]*\1){2,}[ \t\r]*$|<[A-Za-z/!?])/u;

/** A line of indented code at top level, as CommonMark reads one: four columns, a tab after up to three spaces reaching the fourth. */
const INDENTED_CODE = /^(?: {4}| {0,3}\t)/u;

/** The start of an HTML block, as CommonMark's conditions open one: `<` then a letter, `/`, `!` or `?`. */
const HTML_START = /^ {0,3}<[A-Za-z/!?]/u;

/** The opening of block quotes and list items, nested in any order: each quote's marker and its spaces, each item's marker and one space. */
const QUOTE_OR_ITEM = /^(?: {0,3}(?:>[ \t]*|(?:[-*+]|\d{1,9}[.)])[ \t]))+/u;

/**
 * A line this reader does not read as part of a table, with its content: indented code at top
 * level, which in a list item is the item's content, or a line opening a block quote or a list
 * item; `undefined` for a line read at top level.
 */
function containerOf(line: string): { readonly indented: boolean; readonly rest: string } | undefined {
  if (INDENTED_CODE.test(line)) {
    return { indented: true, rest: line.trimStart() };
  }
  const opening = QUOTE_OR_ITEM.exec(line);
  return opening === null ? undefined : { indented: false, rest: line.slice(opening[0].length) };
}

/** A line's content once a quote's or an item's opening is taken off; `split` trims what is left. */
function contentOf(line: string): string {
  return line.slice(QUOTE_OR_ITEM.exec(line)?.[0].length ?? 0);
}

/**
 * The tables of a Markdown text, outside fenced blocks and indented code, as GFM reads them: a
 * run of lines opening with `|`, a closed header, then its closed separator, then its rows; or a
 * header without its leading pipe over a delimiter row of as many cells, its outer pipes
 * optional, then its rows. A row may leave out its closing pipe, and its leading pipe when it
 * opens no other block. A run opening with a pipe that is no table is a problem, and so are a
 * header over a delimiter row inside a block quote or a list item, a line indented four columns
 * that opens with a pipe or is a header over a delimiter row (code at top level, a table inside
 * a list item), a fence never closed over a line opening with a pipe, a line opening with `<` and
 * holding a pipe under a table, and a fence opened inside an HTML block. Prose holding a pipe over
 * no delimiter row is prose, and so is a quoted pipe line over none. Not read: HTML blocks and
 * comments.
 */
function tablesOf(text: string): Tables {
  const runs: { start: number; bare: boolean; lines: [string, ...string[]] }[] = [];
  const said: { readonly line: number; readonly problem: string }[] = [];
  const lines = text.split("\n");
  let fence: { readonly run: string; readonly line: number; piped: boolean } | undefined;
  /** The index of the last line of a group of lines this reader does not read whose problem is said: said once a group. */
  let unreadAt: number | undefined;
  /** Whether an HTML block may be open: a line opened one, and no blank line has followed. */
  let html = false;
  lines.forEach((line, index) => {
    const marker = fenceOf(line);
    // A run is of one character, so its first tells which.
    if (fence !== undefined) {
      const closes = marker !== undefined && marker.run.at(0) === fence.run.at(0) && marker.run.length >= fence.run.length && marker.info.trim() === "";
      fence.piped ||= line.trimStart().startsWith("|");
      fence = closes ? undefined : fence;
      return;
    }
    if (marker !== undefined && !(marker.run.at(0) === "`" && marker.info.includes("`"))) {
      if (html) {
        // GitHub reads the fence as the HTML block's text, which this reader cannot tell.
        said.push({ line: index + 1, problem: "a fence inside an HTML block, which this tool does not read" });
      }
      fence = { run: marker.run, line: index + 1, piped: false };
      return;
    }
    html = (html || HTML_START.test(line)) && line.trim() !== "";
    const next = lines[index + 1];
    const contained = containerOf(line);
    if (contained !== undefined) {
      // A header over a delimiter row, either taken out of its container, is a table GitHub may
      // show: under a quote or an item, a delimiter row inside it (a lazy line at the margin
      // continues its paragraph instead); indented, a line opening with a pipe is a row too.
      const inside = next !== undefined && (contained.indented || QUOTE_OR_ITEM.test(next) || /^[ \t]/u.test(next));
      const table = (inside && hasPipe(contained.rest) && isDelimiter(contentOf(next), split(contained.rest).cells.length)) || (contained.indented && contained.rest.startsWith("|"));
      if (unreadAt === index - 1 || table) {
        if (unreadAt !== index - 1) {
          said.push({ line: index + 1, problem: contained.indented ? "a table indented four columns or more (code at top level, a table in a list item), which this tool does not read" : "a table or code inside a block quote or a list item, which this tool does not read" });
        }
        unreadAt = index;
      }
      return;
    }
    const last = runs.at(-1);
    const follows = last !== undefined && last.start + last.lines.length === index;
    if (follows && HTML_START.test(line) && hasPipe(line)) {
      // GitHub shows it as a row, or as the start of an HTML block: this reader cannot tell which.
      said.push({ line: index + 1, problem: "a line opening with `<` holding a pipe under a table, which this tool does not read" });
      return;
    }
    // Under a header and its separator, GFM reads a line as a row, its leading pipe left out,
    // unless it is blank or opens another block; under a header without its leading pipe, the
    // delimiter row found below it.
    const continues = follows && (last.lines.length >= 2 ? !OPENS_A_BLOCK.test(line) : last.bare);
    if (continues || (follows && line.trimStart().startsWith("|"))) {
      last.lines.push(line);
    } else if (line.trimStart().startsWith("|")) {
      runs.push({ start: index, bare: false, lines: [line] });
    } else if (next !== undefined && hasPipe(line) && !OPENS_A_BLOCK.test(line) && isDelimiter(next, split(line).cells.length)) {
      runs.push({ start: index, bare: true, lines: [line] });
    }
  });
  if (fence?.piped === true) {
    said.push({ line: fence.line, problem: "a fence never closed, over lines opening with a pipe" });
  }
  const tables: Table[] = [];
  for (const { start, bare, lines: [header, separator, ...rows] } of runs) {
    const head = split(header);
    // A run opened without a pipe has its delimiter row by construction.
    if (!bare && (separator === undefined || !head.closed || !isSeparator(separator, head.cells.length))) {
      said.push({ line: start + 1, problem: "lines opening with a pipe that form no table" });
      continue;
    }
    // A row may leave out its closing pipe, as GFM allows; one cut short shows as a row of
    // another count of cells, which its reader refuses with both counts.
    tables.push({ header: head.cells, line: start + 1, rows: rows.map((row, offset) => ({ ...split(row), line: start + 3 + offset })) });
  }
  const problems = said.toSorted((one, other) => one.line - other.line).map(({ line, problem }) => `line ${String(line)}: ${problem}`);
  return { tables, problems };
}

/**
 * Why a row's count of cells is not its header's: both counts, and, for one cell more on a row
 * that does not end with a pipe, that the last sits after the row's closing pipe, where GFM
 * drops it (a disposition written after the table's last column).
 */
function miscount(row: TableRow, width: number): string {
  const counts = `${cellCount(row.cells.length)}, the header has ${String(width)}`;
  return !row.closed && row.cells.length === width + 1 ? `${counts}: the last sits after the row's closing pipe, where GFM drops it` : counts;
}

/** `<n> cell` or `<n> cells`. */
function cellCount(count: number): string {
  return `${String(count)} ${count === 1 ? "cell" : "cells"}`;
}

/** Where each named column is in a header (case ignored), or why the header is refused. */
function columnsOf(header: readonly string[], names: readonly string[]): ReadonlyMap<string, number> | string {
  const found = new Map<string, number>();
  for (const name of names) {
    const at = header.flatMap((cell, index) => (cell.toLowerCase() === name.toLowerCase() ? [index] : []));
    if (at.length > 1) {
      return `the header names ${name} twice`;
    }
    for (const index of at) {
      found.set(name, index);
    }
  }
  return found;
}

/** A header cell naming the Id or the Disposition column in other words: an id among other words, or a disposition in any form. */
const NEAR_COLUMN = /\bids?\b|disposition/iu;

/**
 * A cell's words opening with a state not settled, a word of its own (not `open-loop`): `open` (or
 * `still open`), `pending`, `to do` or `waits`; or saying anywhere that its fix landed in part.
 */
const UNSETTLED_START = /^(?:still )?(?:open|pending|awaiting|to do|waits)(?=$|[\s:;,.)])|\bpartly (?:landed|done|fixed|applied|merged)\b/iu;

/**
 * Whether a cell of a table without Id and Disposition columns holds a state not settled: its
 * words (`plainOf`) open with one, or say not landed or deferred anywhere, as `caution.ts` reads them.
 */
function unsettledState(cell: string): boolean {
  return UNSETTLED_START.test(plainOf(cell).trim()) || saysNotLanded([cell]) || saysDeferred(cell);
}

/**
 * The findings of a register: the rows of every table whose header names an `Id` and a
 * `Disposition` column (case ignored), with its `Owner` column where there is one. An id
 * repeated on adjacent rows of a table names the parts of one finding, one disposition each.
 * Refuses a register with no such table, a header naming a column twice, a row whose cells do
 * not match its header, a row without an id, and an id given again apart from its rows.
 */
export function readRegister(text: string): RegisterRead {
  const rows: Row[] = [];
  const { tables, problems: found } = tablesOf(text);
  const problems = [...found];
  const skipped: number[] = [];
  const seen = new Map<string, number>();
  let read = false;
  for (const table of tables) {
    const columns = columnsOf(table.header, ["Id", "Disposition", "Owner"]);
    if (typeof columns === "string") {
      problems.push(`line ${String(table.line)}: ${columns}`);
      continue;
    }
    const id = columns.get("Id");
    const disposition = columns.get("Disposition");
    if (id === undefined && disposition === undefined) {
      const near = table.header.find((cell) => NEAR_COLUMN.test(cell));
      if (near !== undefined) {
        problems.push(`line ${String(table.line)}: the header names Id or Disposition in other words (${quoted(near)}), not as the register's columns`);
      } else {
        // A second table of the findings by state, each named first: GitHub shows a row open, which
        // this reader would not see; one whose every state is settled is skipped, and said so. A
        // count by state, its states first, is no such table.
        const open = table.rows.flatMap((row) => row.cells.slice(1).filter(unsettledState).map((cell) => ({ line: row.line, cell }))).at(0);
        if (open === undefined) {
          skipped.push(table.line);
        } else {
          problems.push(`line ${String(table.line)}: a table of states this tool does not read, line ${String(open.line)} not settled (${quoted(open.cell)}); settle its findings in the register's Id and Disposition table`);
        }
      }
      continue;
    }
    if (id === undefined || disposition === undefined) {
      problems.push(`line ${String(table.line)}: the header names ${id === undefined ? "Disposition but no Id" : "Id but no Disposition"} column`);
      continue;
    }
    read = true;
    if (table.rows.length === 0) {
      problems.push(`line ${String(table.line)}: a table with no row`);
    }
    const owner = columns.get("Owner");
    // The Id, Disposition and Owner headers are those words alone, so none of them names a commit.
    const commits = table.header.flatMap((cell, index) => (/^(?:fix )?commits?$/iu.test(cell) ? [index] : []));
    let previous: string | undefined;
    for (const row of table.rows) {
      const at = `line ${String(row.line)}`;
      if (row.cells.length !== table.header.length) {
        problems.push(`${at}: ${miscount(row, table.header.length)}`);
        continue;
      }
      const name = cellAt(row.cells, id);
      if (name === "") {
        problems.push(`${at}: no id`);
        continue;
      }
      const earlier = seen.get(name);
      if (earlier !== undefined && name !== previous) {
        problems.push(`${at}: ${quoted(name)} already on line ${String(earlier)}, apart from its rows`);
        continue;
      }
      seen.set(name, earlier ?? row.line);
      previous = name;
      // A header without an Owner column reads at -1, where a slice to the next index holds no cell.
      const named = cellAt(row.cells, owner ?? -1);
      rows.push({ id: name, line: row.line, owner: named === "" ? undefined : named, disposition: parseDisposition(cellAt(row.cells, disposition)), commits: commits.map((index) => cellAt(row.cells, index)), after: row.cells.filter((_cell, index) => index > disposition && index !== id && index !== owner), beside: row.cells.filter((_cell, index) => index !== disposition && index !== id && index !== owner) });
    }
  }
  return { rows, problems: !read && problems.length === 0 ? ["no table with an Id and a Disposition column"] : problems, skipped };
}

/**
 * The roster: one table, its header opening with `Owner` and `State` exactly, each owner
 * named once, each state `active` or `closed`; the other columns and the prose ignored. On
 * any problem, no owner at all, so that nothing is read from a roster half understood.
 */
export function readRoster(text: string): RosterRead {
  const { tables, problems: found } = tablesOf(text);
  const [table, second] = tables;
  const refused = (why: readonly string[]): RosterRead => ({ owners: new Map(), problems: why });
  if (found.length > 0) {
    return refused(found);
  }
  if (table === undefined) {
    return refused(["no table"]);
  }
  if (second !== undefined) {
    return refused([`line ${String(second.line)}: a second table`]);
  }
  if (table.header[0] !== "Owner" || table.header[1] !== "State") {
    return refused([`line ${String(table.line)}: the roster's header opens with Owner and State`]);
  }
  const owners = new Map<string, OwnerState>();
  const lines = new Map<string, number>();
  const problems: string[] = [];
  for (const row of table.rows) {
    const at = `line ${String(row.line)}`;
    if (row.cells.length !== table.header.length) {
      problems.push(`${at}: ${miscount(row, table.header.length)}`);
      continue;
    }
    const name = cellAt(row.cells, 0);
    const state = cellAt(row.cells, 1);
    const earlier = lines.get(name);
    if (name === "") {
      problems.push(`${at}: no owner name`);
    } else if (state !== "active" && state !== "closed") {
      problems.push(`${at}: ${quoted(name)}'s state is ${quoted(state)}, not active or closed`);
    } else if (earlier !== undefined) {
      problems.push(`${at}: ${quoted(name)} already on line ${String(earlier)}`);
    } else {
      lines.set(name, row.line);
      owners.set(name, state);
    }
  }
  return problems.length === 0 ? { owners, problems } : refused(problems);
}
