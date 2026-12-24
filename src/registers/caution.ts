import { escaped } from "../escaped.ts";
import type { Row } from "./read.ts";

/** A row naming a part of its finding: a disposition for the whole would drop the rest, which only a person can split into rows. */
const PART = /\b(?:parts?|partly|partial(?:ly)?|rest of|half|remainder)\b/iu;

/** A cell deferring work: beside a disposition that lands or rejects the finding, a part of it left for later. */
const DEFERRAL = /\bdefer(?:red)?\b/iu;

/** A cell naming lettered parts, as reviews write them: `a: …`, `b, c: …`, at its start or after a sentence. */
const LETTERED = /(?<=^|[.;]\s*)[a-h](?:, [a-h])*:(?= )/u;

/** A row saying its fix has not landed or been filed, in any case. */
const NOT_LANDED = /(?:\bnot|n't) (?:yet )?(?:landed|on main|in main|on the main branch|merged|filed)\b|\b(?:never landed|did not land|unlanded|unmerged|only on the branch|absent from|still to come|(?:pending|awaiting) (?:(?:its|the|a|[\w-]+'s) )?(?:merges?|landing|push|train)\b|reverted)\b/iu;

/** A quoted run of a cell, straight or curly quotes: another text's words (a step's title, a subject). */
const QUOTED = /"[^"]*"|\u201c[^\u201d]*\u201d/gu;

/** A code span holding a quote: dropped first, so that its quote pairs with no quote outside it. */
const QUOTING_CODE = /`[^`]*["\u201c\u201d][^`]*`/gu;

/**
 * A cell as its words read: code spans holding a quote and quoted runs dropped, and backticks,
 * which set a word as code (`main`), removed.
 */
export function plainOf(cell: string): string {
  return cell.replaceAll(QUOTING_CODE, " ").replaceAll(QUOTED, " ").replaceAll("`", "");
}

/** The cells as their words read (`plainOf`). */
function plain(cells: readonly string[]): readonly string[] {
  return cells.map(plainOf);
}

/** Whether a cell defers some of a finding's work. */
export function saysDeferred(cell: string): boolean {
  return DEFERRAL.test(plainOf(cell));
}

/** A part a cell names: the words that name it, and the cell, as written. */
interface Part {
  /** The words naming the part (`half`, `b, c:`, `deferred`). */
  readonly word: string;
  /** The cell they stand in. */
  readonly cell: string;
}

/**
 * The first part one of the cells names, by word or by letter, or, `deferring` false, by deferring
 * some of it (beside a deferral to a step, deferring is what the row says of the whole).
 */
function partOf(cells: readonly string[], deferring: boolean): Part | undefined {
  for (const cell of cells) {
    const words = plainOf(cell);
    const named = PART.exec(words) ?? LETTERED.exec(words) ?? (deferring ? null : DEFERRAL.exec(words));
    if (named !== null) {
      return { word: named[0], cell };
    }
  }
  return undefined;
}

/** Whether one of the cells names a part of a finding (`partOf`). */
export function namesAPart(cells: readonly string[], deferring: boolean): boolean {
  return partOf(cells, deferring) !== undefined;
}

/** Whether one of the cells says a fix has not landed or been filed. */
export function saysNotLanded(cells: readonly string[]): boolean {
  return plain(cells).some((cell) => NOT_LANDED.test(cell));
}

/** The longest cell a caution quotes, escaped. */
const QUOTED_CELL = 80;

/**
 * Why a row whose disposition settles it (a commit, a step, a rejection) is not settled by its own
 * cells, or `undefined` (always for any other row): a cell
 * beside its disposition, left of it or right, names a part of the finding (the words and the cell
 * said), or says that it has not landed or been filed; a rejected row's only a part, since a
 * rejected finding has nothing to land. In an id's run of rows (`rows` holding the register's), a
 * cell the same in every row of the run describes the split itself and is not read for a part.
 * What a cell quotes is another text's words and is not read, nor is the disposition: a canonical
 * one holds neither (`commit`, `step`, `rejected` and their text), and the words of a commit's
 * subject are its own.
 */
export function cautionOf(row: Row, rows: readonly Row[]): string | undefined {
  // `open`, `waits:` and a disposition out of its forms settle nothing for a cell to undo.
  if (row.disposition.kind !== "commit" && row.disposition.kind !== "step" && row.disposition.kind !== "rejected") {
    return undefined;
  }
  const run = rows.filter((other) => other.id === row.id);
  const own = run.length < 2 ? row.beside : row.beside.filter((cell, index) => !run.every((other) => other.beside[index] === cell));
  const part = partOf(own, row.disposition.kind === "step");
  if (part !== undefined) {
    return `names a part ("${escaped(part.word, QUOTED_CELL)}" in "${escaped(part.cell, QUOTED_CELL)}"); split it into rows`;
  }
  return row.disposition.kind !== "rejected" && saysNotLanded(row.beside) ? "its cells say not landed" : undefined;
}
