import { shown } from "../escaped.ts";
import type { Row } from "./read.ts";
import type { Status } from "./status.ts";

/** Where a commit's subject first landed: the commit's date as git's `%cs` gives it, and the checkout and ref it is on. */
export interface Landing {
  /** The committer date, `YYYY-MM-DD`. */
  readonly date: string;
  /** The checkout whose history holds it. */
  readonly checkout: string;
  /** The ref whose history holds it. */
  readonly ref: string;
}

/** The header line of the table, its columns separated by tabs. */
export const TSV_HEADER = ["run", "id", "owner", "state", "committer date", "checkout", "ref"].join("\t");

/** A row's state: landed, filed, rejected, or else open. */
function stateOf(row: Row, status: Status): string {
  if (status.landed.includes(row)) {
    return "landed";
  }
  if (status.filed.includes(row)) {
    return "filed";
  }
  if (status.ambiguous.includes(row)) {
    return "ambiguous";
  }
  return status.rejected.includes(row) ? "rejected" : "open";
}

/**
 * A TSV field, written so that it reads back exactly: whole, by the package's one rule
 * (`shown`), so that no field holds a tab or a line break, none reorders a line, and none is
 * shortened in silence.
 */
export function tsvField(text: string): string {
  return shown(text);
}

/**
 * The lines of `tsv`: the header, then each row in the register's order: the run
 * named, its id, its owner (empty when none), its state, and for a landed row the date and
 * the checkout and ref it first landed on (empty otherwise); every field written by
 * [`tsvField`], whole and read back exactly.
 */
export function tsvLines(run: string, rows: readonly Row[], status: Status, landings: ReadonlyMap<string, Landing>): readonly string[] {
  // A disposition other than a commit holds no subject, on which no landing is keyed.
  const held: ReadonlyMap<string | undefined, Landing> = landings;
  return [
    TSV_HEADER,
    ...rows.map((row) => {
      const state = stateOf(row, status);
      // Only a landed row is given its landing: an open one's subject may have landed while its cells keep it open.
      const landing = state === "landed" ? held.get(row.disposition.subject) : undefined;
      return [tsvField(run), tsvField(row.id), tsvField(row.owner ?? ""), state, landing?.date ?? "", tsvField(landing?.checkout ?? ""), tsvField(landing?.ref ?? "")].join("\t");
    }),
  ];
}
