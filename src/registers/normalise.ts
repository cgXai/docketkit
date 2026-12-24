import { namesAPart, saysNotLanded } from "./caution.ts";
import type { Row } from "./read.ts";
import { citedHashes, FEWEST_WORDS } from "./status.ts";

/** What the normaliser proposes for a row: nothing to do, a disposition in its form, or why it cannot say. */
export type Proposal =
  /** The disposition is already in one of the forms. */
  | { readonly kind: "canonical" }
  /** The disposition, in its form, that the row's cells say. */
  | { readonly kind: "rewrite"; readonly to: string }
  /** No form the cells say alone; a person writes it. */
  | { readonly kind: "none"; readonly why: string };

/** A commit's subject quoted in a cell: `"<type>(<scope>)!: <summary>"`, the scope and the mark optional. */
const QUOTED_SUBJECT = /"([a-z]+(?:\([^)"]*\))?!?: [^"]+)"/gu;

/** One commit, a hash in either case or a subject quoted whole, as a good form writes it. */
const ONE_COMMIT = String.raw`(?:[0-9A-Fa-f]{7,40}|"[a-z]+(?:\([^)"]*\))?!?: [^"]+")`;

/** A disposition cell in a good form: the keyword, then nothing or one commit, a colon and a final period allowed. */
const GOOD_TEXT = new RegExp(`^(?:applied|fixed|landed|approved)(?::? ${ONE_COMMIT})?\\.?$`, "iu");

/** A commit column's cell in a good form: empty, or one commit and a final period allowed. */
const GOOD_CELL = new RegExp(
  `^(?:${ONE_COMMIT}\\.?)?$`,
  // Stryker disable next-line StringLiteral: without an i flag to widen, the pattern holds no construct whose meaning the u flag changes; equivalent.
  "u",
);

/** A cell opening with a board step, spaces apart. */
const STEP_FIRST = /^\s*#[1-9][0-9]{0,5} step [1-9]/u;

/** A board step cited in a cell: `#<card> step <step>`, each of at most six digits, as the register's form reads them, then its words if quoted right after it, straight or curly. */
const STEP = /#([1-9][0-9]{0,5}) step ([1-9][0-9]{0,5})(?![0-9])(?:\s*(?:"([^"]+)"|\u201c([^\u201d]+)\u201d))?/gu;


/** The distinct values of a list, in their first order. */
function distinct(values: readonly string[]): readonly string[] {
  return [...new Set(values)];
}

/** `<n> <noun>s`, for a count of several. */
function several(count: number, noun: string): string {
  return `names ${String(count)} ${noun}s; the form holds one`;
}

/**
 * The commits a row's cells name: subjects quoted whole, and hashes resolved to their subjects;
 * `undefined` when `subjectOf` resolves one of its hashes to none, since a fix half named is no
 * fix to propose.
 */
function commitsOf(evidence: string, subjectOf: (hash: string) => string | undefined): readonly string[] | undefined {
  const quoted = [...evidence.matchAll(QUOTED_SUBJECT)].map((match) => String(match[1]));
  const resolved = citedHashes(evidence, subjectOf).map(({ subject }) => subject);
  const subjects = resolved.filter((subject) => subject !== undefined);
  return subjects.length < resolved.length ? undefined : distinct([...quoted, ...subjects]);
}

/** A commit's disposition from the commits a row names (`undefined`: one git does not resolve), or `open` when it names none and `open` is what it means. */
function fromCommits(commits: readonly string[] | undefined, noneMeansOpen: boolean): Proposal {
  if (commits === undefined) {
    return { kind: "none", why: "names a commit git does not resolve" };
  }
  const [only] = commits;
  if (commits.length > 1) {
    return { kind: "none", why: several(commits.length, "commit") };
  }
  if (only !== undefined) {
    return { kind: "rewrite", to: `commit ${only}` };
  }
  return noneMeansOpen ? { kind: "rewrite", to: "open" } : { kind: "none", why: "names no commit git resolves" };
}

/**
 * What a row's disposition is in its form, read from its disposition cell and the cells right
 * of it, never written anywhere: an empty cell is `open`; `rejected` gives its reason (the
 * rest of the cell, else the cells after it); `deferred` its one step, from its own cell, else from the cells that open with one, with the
 * words quoted right after it (`FEWEST_WORDS` at least, no straight quote among them); `applied`, `fixed` and
 * `landed` their one commit, a subject quoted whole or a hash `subjectOf` resolves, only in a good
 * form (`GOOD_TEXT`, `GOOD_CELL`); `approved`
 * its one commit, or `open` when it names none or says it is not landed. Anything else, and a cell naming several
 * commits or steps, has no proposal: the forms hold one, and only a person can split it.
 */
export function propose(row: Row, subjectOf: (hash: string) => string | undefined): Proposal {
  if (row.disposition.kind !== "unread") {
    return { kind: "canonical" };
  }
  const text = row.disposition.text;
  if (text === "") {
    return { kind: "rewrite", to: "open" };
  }
  // Reasons are read from every cell right of the disposition, steps as `deferred` says; a commit only from the
  // disposition and the columns that name one, since prose cites commits as context ("absent
  // from main at <hash>") as often as fixes.
  const fixes = [text, ...row.commits].join(" ");
  // The words that undo a settling disposition, read as `check` reads them: in the disposition
  // and in every cell beside it.
  const all = [text, ...row.beside];
  const keyword = /^[a-z]+/u.exec(text.replaceAll("*", "").toLowerCase())?.[0];
  if (namesAPart(all, keyword === "deferred")) {
    return { kind: "none", why: "names a part; split it into rows" };
  }
  const landedNot = saysNotLanded(all);
  switch (keyword) {
    case "rejected": {
      const rest = text.replaceAll("*", "").slice(keyword.length).replace(/^[\s:,;.-]+/u, "");
      const reason = rest === "" ? row.after.filter((cell) => cell !== "").join("; ") : rest;
      return reason === "" ? { kind: "none", why: "gives no reason" } : { kind: "rewrite", to: `rejected: ${reason}` };
    }
    case "deferred": {
      // The disposition's own steps first; another cell's only when it opens with one, since
      // prose cites other steps as context ("see #7 step 9").
      const own = [...text.matchAll(STEP)];
      const cited = own.length > 0 ? own : row.after.filter((cell) => STEP_FIRST.test(cell)).flatMap((cell) => [...cell.matchAll(STEP)]);
      const steps = distinct(cited.map((match) => `step #${String(match[1])} ${String(match[2])}`));
      const [only] = steps;
      if (steps.length > 1) {
        return { kind: "none", why: several(steps.length, "step") };
      }
      if (only === undefined) {
        return { kind: "none", why: "names no step" };
      }
      // The step's words, as `check` files it: quoted right after it, in its own cell, at least
      // `FEWEST_WORDS` of them (without the board, the whole title cannot be told), and none a
      // straight quote, which the form's quote cannot hold.
      const words = cited.map((match) => (match[3] ?? match[4])?.replace(/\s+/gu, " ").trim()).find((quoted) => quoted !== undefined && quoted !== "");
      const fit = words !== undefined && words.split(" ").length >= FEWEST_WORDS && !words.includes('"');
      return fit ? { kind: "rewrite", to: `${only} "${words}"` } : { kind: "none", why: `names ${only}; quote at least ${String(FEWEST_WORDS)} of its words` };
    }
    case "applied":
    case "fixed":
    case "landed":
    case "approved":
      // A row that says its fix has not landed may cite the commit it was looked for at, which is not its fix.
      if (landedNot) {
        return { kind: "rewrite", to: "open" };
      }
      // Only the good forms, never a cell of prose around a commit ("b: <hash>", "<hash> only a"):
      // what a form does not say, a person reads.
      if (!GOOD_TEXT.test(text.replaceAll("*", "")) || !row.commits.every((cell) => GOOD_CELL.test(cell.trim()))) {
        return { kind: "none", why: "holds more than its keyword and one commit; a person writes it" };
      }
      return fromCommits(commitsOf(fixes, subjectOf), keyword === "approved");
    case undefined:
    default:
      return { kind: "none", why: "not a disposition it proposes for" };
  }
}
