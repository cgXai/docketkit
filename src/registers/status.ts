import { escaped } from "../escaped.ts";
import type { Steps } from "../board.ts";
import { cautionOf } from "./caution.ts";
import { type Disposition, PRINTED, type Row, type OwnerState } from "./read.ts";

/** The rows of a register by what became of them. */
export interface Status {
  /** Fixed by a commit whose subject is on the history read. */
  readonly landed: readonly Row[];
  /** Not landed, filed nor rejected: `open`, `waits:`, a disposition not in its form, a commit not found, or a step no board named holds. */
  readonly open: readonly Row[];
  /** The open rows whose commit's subject is found only before the day given (`--since`). */
  readonly ambiguous: readonly Row[];
  /** The open rows whose owner is missing, not on the roster, or closed. */
  readonly orphaned: readonly Row[];
  /** Filed as a board step that a board named holds. */
  readonly filed: readonly Row[];
  /** Decided against. */
  readonly rejected: readonly Row[];
  /** The rows whose disposition would settle them (a commit, a step, a rejection) but whose own cells undo it, each with why (`cautionOf`). */
  readonly cautioned: ReadonlyMap<Row, string>;
}


/** Words quoted at a cell's start (a cell is read trimmed), straight or curly quotes. */
const OPENING_QUOTE = /^(?:"([^"]+)"|“([^”]+)”)/u;

/** The fewest words a quote holds to name a step, unless it is the step's whole title: one or two words open too many titles ("The", "A test"). */
export const FEWEST_WORDS = 3;

/** Text with its runs of spaces made one and its ends trimmed, as a title and a quote are compared. */
function spaced(text: string): string {
  return text.replace(/\s+/gu, " ").trim();
}

/**
 * Why a row is not filed as the board step it names, or the empty text when it is: no board
 * named, no board named holding step M of card N, no words of the step quoted, words quoted that
 * open no title there (spaces normalised), that open another step's title of card N too, or too
 * few of them: `FEWEST_WORDS` at least, or the whole title. The words are the form's quote, which
 * then alone decides; else the quote each cell right of the disposition (or in a commit column)
 * opens with, every one of them agreeing, since prose quotes other texts; a cell left of it never
 * files a step.
 */
export function filingOf(row: Row, boards: readonly Steps[]): string {
  const { card, step, quote } = row.disposition;
  if (boards.length === 0) {
    return "no board named";
  }
  // A row other than a step names no card, which no board holds.
  const index = (step ?? 0) - 1;
  const titles = boards.flatMap((board) => {
    const cards: ReadonlyMap<number | undefined, readonly string[]> = board;
    const title = cards.get(card)?.[index];
    return title === undefined ? [] : [spaced(title)];
  });
  if (titles.length === 0) {
    return "not on the boards named";
  }
  const words = (text: string | undefined): readonly string[] => (text === undefined || spaced(text) === "" ? [] : [spaced(text)]);
  const formed = words(quote);
  const opening = [...row.commits, ...row.after].flatMap((cell) => {
    const match = OPENING_QUOTE.exec(cell);
    return words(match?.[1] ?? match?.[2]);
  });
  const quotes = formed.length > 0 ? formed : opening;
  if (quotes.length === 0) {
    return "no words of the step quoted";
  }
  if (!quotes.every((said) => titles.some((title) => title.startsWith(said)))) {
    return `the words quoted are not step #${String(card)} ${String(step)}'s`;
  }
  // Another step of the card whose title opens with the same words: they name neither.
  const others = boards.flatMap((board) => {
    const cards: ReadonlyMap<number | undefined, readonly string[]> = board;
    const steps = cards.get(card);
    if (steps === undefined) {
      return [];
    }
    return steps.flatMap((title, at) => (at !== index && quotes.some((said) => spaced(title).startsWith(said)) ? [at + 1] : []));
  });
  const other = others.at(0);
  if (other !== undefined) {
    return `the words quoted open steps ${String(step)} and ${String(other)} of card #${String(card)}: quote more`;
  }
  const enough = quotes.every((said) => said.split(" ").length >= FEWEST_WORDS || titles.includes(said));
  return enough ? "" : `the words quoted are too few: ${String(FEWEST_WORDS)} at least, or the whole title`;
}

/**
 * Sorts `rows` by their dispositions, a commit landed when `subjects` holds its subject whole and
 * ambiguous when it is not landed but `found` (every subject found, on any day) holds it, a step filed
 * when one of `boards` holds it. A commit row in `strays` (its cells name a commit on none of the refs)
 * lands nothing: a fix half on the refs is open.
 */
export function statusOf(rows: readonly Row[], roster: ReadonlyMap<string, OwnerState>, subjects: ReadonlySet<string>, boards: readonly Steps[], found: ReadonlySet<string>, strays: ReadonlyMap<Row, Stray>): Status {
  // A disposition other than a commit holds no subject, which no set of subjects holds.
  const held: ReadonlySet<string | undefined> = subjects;
  const before: ReadonlySet<string | undefined> = found;
  // A row without an owner names no owner, which no roster holds.
  const owners: ReadonlyMap<string | undefined, OwnerState> = roster;
  // A row whose own cells say it is not settled stays open, whatever its disposition settles.
  const cautioned = new Map(rows.flatMap((row) => {
    const why = cautionOf(row, rows);
    return why === undefined ? [] : [[row, why] as const];
  }));
  const settles = (row: Row): boolean => !cautioned.has(row);
  const landed = rows.filter((row) => held.has(row.disposition.subject) && settles(row) && !strays.has(row));
  const filed = rows.filter((row) => filingOf(row, boards) === "" && settles(row));
  const rejected = rows.filter((row) => row.disposition.kind === "rejected" && settles(row));
  const open = rows.filter((row) => !landed.includes(row) && !filed.includes(row) && !rejected.includes(row));
  return {
    landed,
    open,
    // Ambiguous only when its subject is not landed: a landed subject whose row its cells keep open is plainly open.
    ambiguous: open.filter((row) => before.has(row.disposition.subject) && !held.has(row.disposition.subject)),
    orphaned: open.filter((row) => owners.get(row.owner) !== "active"),
    filed,
    rejected,
    cautioned,
  };
}

/** A token a cell may cite a commit by: 7 to 40 hexadecimal digits, in either case, as git reads them. */
const HEX = /\b[0-9a-f]{7,40}\b/giu;

/** A hash a cell cites, and the subject of the commit it names, `undefined` when no checkout resolves it. */
export interface Cited {
  /** The hash as written. */
  readonly hash: string;
  /** The subject of its commit, or `undefined`. */
  readonly subject: string | undefined;
}

/** The words before a hash that mark it as the tree a text speaks of, not a commit of the fix: `grown at <hash>`, `absent from <hash>`. */
const CONTEXT = /\b(?:at|absent from)\s+$/iu;

/**
 * The hashes a text cites: every token of `HEX` that `subjectOf` resolves, and every one it does
 * not that mixes digits and letters, as a short hash almost always does, unless written right
 * after `at` or `absent from` (`CONTEXT`). A token of digits alone (a date, a count) or letters
 * alone (a word, `defaced`) is a hash only when it resolves.
 */
export function citedHashes(text: string, subjectOf: (hash: string) => string | undefined): readonly Cited[] {
  return [...text.matchAll(HEX)].flatMap(({ 0: hash, index }) => {
    const subject = subjectOf(hash);
    const unresolvedCommit = /[0-9]/u.test(hash) && /[a-f]/iu.test(hash) && !CONTEXT.test(text.slice(0, index));
    return subject !== undefined || unresolvedCommit ? [{ hash, subject }] : [];
  });
}

/** A hash a commit row's cells cite that does not land the row: one no checkout resolves, or one whose commit is on none of the refs. */
export interface Stray {
  /** The hash as written. */
  readonly hash: string;
  /** Whether a checkout resolves it, its commit then on none of the refs. */
  readonly resolved: boolean;
}

/**
 * The commit rows whose cells beside the disposition cite a hash (`citedHashes`) that no checkout
 * resolves, or whose subject `found` (every subject on the refs, any day) lacks, each with the
 * first such hash: a fix's second commit never pushed, or never fetched, lands half of it.
 */
export function straysOf(rows: readonly Row[], subjectOf: (hash: string) => string | undefined, found: ReadonlySet<string>): ReadonlyMap<Row, Stray> {
  const strays = new Map<Row, Stray>();
  // A hash no checkout resolves has no subject, which no set of subjects holds.
  const known: ReadonlySet<string | undefined> = found;
  for (const row of rows.filter((each) => each.disposition.kind === "commit")) {
    const stray = row.beside.flatMap((cell) => citedHashes(cell, subjectOf)).find(({ subject }) => !known.has(subject));
    if (stray !== undefined) {
      strays.set(row, { hash: stray.hash, resolved: stray.subject !== undefined });
    }
  }
  return strays;
}

/** Why a stray keeps its row open, `ref` naming the refs read. */
export function strayWhy(stray: Stray, ref: string): string {
  return stray.resolved ? `names a commit not on ${ref}: ${stray.hash}` : `names a commit git does not resolve: ${stray.hash}`;
}

/** A disposition as the register writes it in its form, or as written when it is in none, an empty cell as `(empty)`. */
export function written(disposition: Disposition): string {
  switch (disposition.kind) {
    case "open":
      return "open";
    case "commit":
      return `commit ${disposition.subject}`;
    case "step":
      return `step #${String(disposition.card)} ${String(disposition.step)}${disposition.quote === undefined ? "" : ` "${disposition.quote}"`}`;
    case "rejected":
      return `rejected: ${disposition.reason}`;
    case "waits":
      return `waits: ${disposition.what}`;
    case "unread":
      // An empty cell would print as nothing, beside its colon.
      return disposition.text === "" ? "(empty)" : disposition.text;
  }
}

/** A row's owner, escaped, or `(no owner)`. */
function ownerOf(row: Row): string {
  return row.owner === undefined ? "(no owner)" : escaped(row.owner, PRINTED);
}

/** Why an open row has no active owner, after its owner. */
function orphanReason(row: Row, roster: ReadonlyMap<string, OwnerState>): string {
  if (row.owner === undefined) {
    return "";
  }
  return roster.has(row.owner) ? " (closed)" : " (not on the roster)";
}


/** The lines of a status: the counts, then each landed, open, orphaned, filed and rejected row. */
export function statusLines(status: Status, roster: ReadonlyMap<string, OwnerState>, ref: string, boards: readonly Steps[], since: string, strays: ReadonlyMap<Row, Stray>): readonly string[] {
  const head = (row: Row): string => `${escaped(row.id, PRINTED)} ${ownerOf(row)}`;
  const text = (row: Row): string => escaped(written(row.disposition), PRINTED);
  // Only an open row is given a reason: a commit not found (or found only before the day given), or a step not filed.
  const missing = (row: Row): string => {
    const caution = status.cautioned.get(row);
    if (caution !== undefined) {
      return ` (${caution})`;
    }
    const stray = strays.get(row);
    if (stray !== undefined) {
      return ` (${strayWhy(stray, escaped(ref, PRINTED))})`;
    }
    if (row.disposition.kind === "commit") {
      return status.ambiguous.includes(row) ? ` (found on ${escaped(ref, PRINTED)} only before ${since})` : ` (not found on ${escaped(ref, PRINTED)})`;
    }
    return row.disposition.kind === "step" ? ` (${filingOf(row, boards)})` : "";
  };
  return [
    `landed ${String(status.landed.length)}, open ${String(status.open.length)}, no active owner ${String(status.orphaned.length)}, filed ${String(status.filed.length)}, rejected ${String(status.rejected.length)}`,
    ...status.landed.map((row) => `landed ${head(row)} ${text(row)}`),
    ...status.open.map((row) => `open ${head(row)} ${text(row)}${missing(row)}`),
    ...status.orphaned.map((row) => `no active owner ${head(row)}${orphanReason(row, roster)}`),
    ...status.filed.map((row) => `filed ${head(row)} ${text(row)}`),
    ...status.rejected.map((row) => `rejected ${head(row)} ${text(row)}`),
  ];
}
