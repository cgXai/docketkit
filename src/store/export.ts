/**
 * The findings of the store as records, and their exports: JSON Lines, JSON, TSV, CSV, a
 * Markdown table and plain text, each written by its own code with no dependency. Every format
 * holds the same fields; a list (the links, the cells) is written as each format writes a list.
 */

import { shown } from "../escaped.ts";
import type { Row } from "../registers/read.ts";
import { written } from "../registers/status.ts";
import { stateOf, type Finding } from "./state.ts";
import type { ReviewFile } from "./tree.ts";

/** One part of a finding, as every query and export gives it. */
export interface FindingRecord {
  /** The finding's id, `<review>/<row id>`. */
  readonly finding: string;
  /** Its area. */
  readonly area: string;
  /** Its review. */
  readonly review: string;
  /** The part's line in the register, as last recorded. */
  readonly line: number;
  /** `absent`, or the kind of the part's disposition. */
  readonly state: string;
  /** The part's owner, or `undefined` when the register names none. */
  readonly owner: string | undefined;
  /** The part's disposition, as a register writes it. */
  readonly disposition: string;
  /** Whether the finding's review is closed. */
  readonly reviewClosed: boolean;
  /** The finding's last event's time. */
  readonly time: string;
  /** The findings of earlier reviews it was linked to, in the order linked. */
  readonly sameAs: readonly string[];
  /** The part's other cells, in the register's order. */
  readonly cells: readonly string[];
}

/** The filters of a query or an export: each one given keeps only the records that match it. */
export interface Filters {
  /** The area, or `undefined` for every area. */
  readonly area: string | undefined;
  /** The review, or `undefined` for every review. */
  readonly review: string | undefined;
  /** The state, or `undefined` for every state. */
  readonly state: string | undefined;
  /** The owner, or `undefined` for every owner. */
  readonly owner: string | undefined;
}

/** A part's record. */
function recordOf(file: ReviewFile, closed: boolean, finding: Finding, part: Row): FindingRecord {
  return {
    finding: finding.finding,
    area: file.area,
    review: file.review,
    line: part.line,
    state: finding.absent ? "absent" : part.disposition.kind,
    owner: part.owner,
    disposition: written(part.disposition),
    reviewClosed: closed,
    time: finding.time,
    sameAs: finding.sameAs,
    cells: part.beside,
  };
}

/** Text compared in UTF-16 order: -1, 0 or 1. */
function compared(one: string, other: string): number {
  return one === other ? 0 : one < other ? -1 : 1;
}

/** The records of every part of the store's findings that matches every filter given, by area, review and line. */
export function recordsOf(files: readonly ReviewFile[], filters: Filters): readonly FindingRecord[] {
  return files
    .filter((file) => (filters.area === undefined || file.area === filters.area) && (filters.review === undefined || file.review === filters.review))
    .toSorted((one, other) => {
      const byArea = compared(one.area, other.area);
      return byArea === 0 ? compared(one.review, other.review) : byArea;
    })
    .flatMap((file) => {
      const state = stateOf(file.events);
      return state.findings
        .flatMap((finding) => finding.parts.map((part) => recordOf(file, state.closed, finding, part)))
        .filter((record) => (filters.state === undefined || record.state === filters.state) && (filters.owner === undefined || record.owner === filters.owner))
        .toSorted((one, other) => one.line - other.line);
    });
}

/** The formats an export writes. */
export const FORMATS = ["jsonl", "json", "tsv", "csv", "markdown", "txt"] as const;

/** One of the formats. */
export type Format = (typeof FORMATS)[number];

/** Whether a text names a format. */
export function isFormat(name: string): name is Format {
  return FORMATS.some((format) => format === name);
}

/** The columns of the formats that write a header, in their order. */
export const COLUMNS = ["finding", "area", "review", "line", "state", "owner", "disposition", "review closed", "time", "same as", "cells"] as const;

/** A record as JSON, its keys in the columns' order, an owner left out written `null`. */
function recordJson(record: FindingRecord): Readonly<Record<string, unknown>> {
  return {
    finding: record.finding,
    area: record.area,
    review: record.review,
    line: record.line,
    state: record.state,
    owner: record.owner ?? null,
    disposition: record.disposition,
    review_closed: record.reviewClosed,
    time: record.time,
    same_as: record.sameAs,
    cells: record.cells,
  };
}

/** A record's fields as texts, in the columns' order, each list given whole to `list`. */
function fieldsOf(record: FindingRecord, list: (items: readonly string[]) => string): readonly string[] {
  return [record.finding, record.area, record.review, String(record.line), record.state, record.owner ?? "", record.disposition, record.reviewClosed ? "closed" : "", record.time, list(record.sameAs), list(record.cells)];
}

/**
 * A CSV field as RFC 4180 writes one: quoted, its quotes doubled, when it holds a comma, a quote,
 * a carriage return or a line feed; as it is otherwise. A field opening with `=`, `+`, `-` or
 * `@` is written as it is: a spreadsheet may read it as a formula, which the README says.
 */
export function csvField(text: string): string {
  return /[",\r\n]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/**
 * A Markdown table's cell: the package's one rule for untrusted text (`shown`: a backslash
 * doubled, every control or line break written as its code), then each pipe escaped, so that a
 * cell stays one cell of one line and a row opens nothing else; the cell reads back, through
 * GFM's rule of a backslash before a pipe, as `shown` gives it.
 */
export function markdownCell(text: string): string {
  return shown(text).replaceAll("|", "\\|");
}

/** A record as a line of plain text, every field shown by the package's one rule. */
function txtLine(record: FindingRecord): string {
  const links = record.sameAs.length === 0 ? "" : `; same as ${record.sameAs.map(shown).join(", ")}`;
  const closed = record.reviewClosed ? "; review closed" : "";
  return `${shown(record.finding)} (${record.area}, line ${String(record.line)}): ${record.state}, ${record.owner === undefined ? "no owner" : shown(record.owner)}: ${shown(record.disposition)}${links}${closed}; at ${record.time}`;
}

/**
 * The records in a format: JSON Lines, one object a line; JSON, an array indented by two spaces;
 * TSV, a header then a line a record, each field `shown` and a list's items on lines of their
 * own inside it (a line break `shown` writes as its code); CSV, as RFC 4180 writes it, its lines
 * ended by CRLF, a list's items on lines of their own inside its quoted field; Markdown, a GFM
 * table, a list's items separated by `<br>`; plain text, one line a record. Each ends with a newline.
 */
export function exported(records: readonly FindingRecord[], format: Format): string {
  switch (format) {
    case "jsonl":
      return records.map((record) => `${JSON.stringify(recordJson(record))}\n`).join("");
    case "json":
      return `${JSON.stringify(records.map(recordJson), null, 2)}\n`;
    case "tsv":
      return [COLUMNS.join("\t"), ...records.map((record) => fieldsOf(record, (items) => items.join("\n")).map(shown).join("\t"))].map((line) => `${line}\n`).join("");
    case "csv":
      return [COLUMNS.join(","), ...records.map((record) => fieldsOf(record, (items) => items.join("\n")).map(csvField).join(","))].map((line) => `${line}\r\n`).join("");
    case "markdown":
      return [`| ${COLUMNS.join(" | ")} |`, `|${COLUMNS.map(() => "---").join("|")}|`, ...records.map((record) => `| ${fieldsOf(record, (items) => items.map(markdownCell).join("<br>")).map((field, index) => (index >= COLUMNS.length - 2 ? field : markdownCell(field))).join(" | ")} |`)].map((line) => `${line}\n`).join("");
    case "txt":
      return records.map((record) => `${txtLine(record)}\n`).join("");
  }
}
