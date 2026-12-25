/**
 * The store's tree of files: a marker naming the format at its root, then
 * `findings/<area>/<year>/<review>.jsonl`, one file per review, its year the review's own. One
 * store per project, its areas folders inside it. Read whole for every query, file by file: no
 * index, none needed at the sizes measured.
 */

import { escaped } from "../escaped.ts";
import { READ_LIMITS, unlistedCause, unreadCause, type Io } from "../io.ts";
import { PRINTED } from "../registers/read.ts";
import { isArea, isReview, readEvents, type Event } from "./events.ts";

/** The marker's name, at the store's root. */
export const MARKER = "docketkit-store.json";

/** The marker's text: the store's format and version, the one this tool reads and writes. */
export const MARKER_TEXT = '{"format":"docketkit-store","version":1}\n';

/** One review's file of the store. */
export interface ReviewFile {
  /** Its area. */
  readonly area: string;
  /** Its review's name. */
  readonly review: string;
  /** Its path. */
  readonly path: string;
  /** Its events, in its order. */
  readonly events: readonly Event[];
}

/** The path of a review's file in the store at `store`. */
export function reviewPath(store: string, area: string, review: string): string {
  return `${store}/findings/${area}/${review.slice(0, 4)}/${review}.jsonl`;
}

/** A store read: its review files, or every problem that refuses it; `fresh` when it has no marker and no entry, which only `record` begins. */
export type StoreRead = { readonly kind: "read"; readonly files: readonly ReviewFile[] } | { readonly kind: "fresh" } | { readonly kind: "refused"; readonly problems: readonly string[] };

/** The names in a directory, or the problem that keeps it unread. */
function namesIn(io: Io, path: string): readonly string[] | string {
  const listing = io.list(path);
  return listing.kind === "names" ? listing.names : `cannot list ${escaped(path, PRINTED)}: ${unlistedCause(listing)}`;
}

/**
 * The store at `store`, read whole: its marker exactly `MARKER_TEXT`, nothing at its root but the
 * marker and `findings`, nothing under that but areas, years and review files whose names follow
 * their forms (a review's file named `<review>.jsonl` under its own year, in one area only), and
 * each file read exactly as the store writes it (`readEvents`), within `READ_LIMITS.store`. A
 * file left beside another by a write that stopped is refused, named. A directory missing or
 * empty is `fresh`.
 */
export function readStore(io: Io, store: string): StoreRead {
  const root = io.list(store);
  if (root.kind === "missing" || (root.kind === "names" && root.names.length === 0)) {
    return { kind: "fresh" };
  }
  if (root.kind !== "names") {
    return { kind: "refused", problems: [`cannot list ${escaped(store, PRINTED)}: ${unlistedCause(root)}`] };
  }
  const marker = io.read(`${store}/${MARKER}`, READ_LIMITS.text);
  if (marker.kind !== "text") {
    return { kind: "refused", problems: [`${escaped(store, PRINTED)} is not a store: its ${MARKER} is ${unreadCause(marker)}`] };
  }
  if (marker.text !== MARKER_TEXT) {
    return { kind: "refused", problems: [`${escaped(store, PRINTED)} is not a store: its ${MARKER} is not this tool's, version 1`] };
  }
  const problems = root.names.filter((name) => name !== MARKER && name !== "findings").map((name) => `${escaped(`${store}/${name}`, PRINTED)}: not a part of a store`);
  const files: ReviewFile[] = [];
  const areas = root.names.includes("findings") ? namesIn(io, `${store}/findings`) : [];
  if (typeof areas === "string") {
    return { kind: "refused", problems: [...problems, areas] };
  }
  const seen = new Map<string, string>();
  for (const area of areas) {
    const areaPath = `${store}/findings/${area}`;
    const years = isArea(area) ? namesIn(io, areaPath) : `${escaped(areaPath, PRINTED)}: not an area's name, lower-case letters, digits and hyphens`;
    if (typeof years === "string") {
      problems.push(years);
      continue;
    }
    for (const year of years) {
      const yearPath = `${areaPath}/${year}`;
      const names = /^\d{4}$/u.test(year) ? namesIn(io, yearPath) : `${escaped(yearPath, PRINTED)}: not a year`;
      if (typeof names === "string") {
        problems.push(names);
        continue;
      }
      for (const name of names) {
        const path = `${yearPath}/${name}`;
        const review = name.slice(0, -".jsonl".length);
        const elsewhere = seen.get(review);
        if (!name.endsWith(".jsonl") || !isReview(review) || review.slice(0, 4) !== year) {
          problems.push(`${escaped(path, PRINTED)}: not a review's file of ${year}, YYYY-MM-DD-<name>.jsonl`);
        } else if (elsewhere !== undefined) {
          problems.push(`${escaped(path, PRINTED)}: the review ${review} is in the area ${elsewhere} too`);
        } else {
          seen.set(review, area);
          const read = io.read(path, READ_LIMITS.store);
          if (read.kind !== "text") {
            problems.push(`cannot read ${escaped(path, PRINTED)}: ${unreadCause(read)}`);
            continue;
          }
          const events = readEvents(read.text, review);
          problems.push(...events.problems.map((problem) => `${escaped(path, PRINTED)}: ${problem}`));
          files.push({ area, review, path, events: events.events });
        }
      }
    }
  }
  return problems.length === 0 ? { kind: "read", files } : { kind: "refused", problems };
}
