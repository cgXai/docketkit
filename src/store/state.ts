/**
 * The current state of a review's findings, derived from its events: nothing is stored but the
 * events, and every state is computed from them each time it is asked for.
 */

import type { Row } from "../registers/read.ts";
import type { Event } from "./events.ts";

/** One finding as its events leave it. */
export interface Finding {
  /** Its id, `<review>/<row id>`. */
  readonly finding: string;
  /** Its rows as last recorded. */
  readonly parts: readonly Row[];
  /** Whether its register no longer holds it, as the last `record` found. */
  readonly absent: boolean;
  /** The findings of earlier reviews a person linked it to, in the order linked. */
  readonly sameAs: readonly string[];
  /** Its last event's number. */
  readonly n: number;
  /** Its first event's time. */
  readonly opened: string;
  /** Its last event's time. */
  readonly time: string;
}

/** A review as its events leave it. */
export interface ReviewState {
  /** Its findings, by id in the file's order. */
  readonly findings: readonly Finding[];
  /** Whether its last own event closed it. */
  readonly closed: boolean;
  /** Its own events' last number, 0 when it has none. */
  readonly n: number;
  /** The latest time of any of its events, or the empty text when it has none. */
  readonly time: string;
}

/** The state events of one review's file leave, read in the file's order (`readEvents`). */
export function stateOf(events: readonly Event[]): ReviewState {
  const findings = new Map<string, Finding>();
  let closed = false;
  let own = 0;
  for (const event of events) {
    if (event.kind === "closed" || event.kind === "reopened") {
      closed = event.kind === "closed";
      own = event.n;
      continue;
    }
    const before = findings.get(event.finding);
    const base: Finding = before ?? { finding: event.finding, parts: [], absent: false, sameAs: [], n: 0, opened: event.time, time: event.time };
    const moved = { ...base, n: event.n, time: event.time };
    switch (event.kind) {
      case "row":
        findings.set(event.finding, { ...moved, parts: event.parts, absent: false });
        break;
      case "absent":
        findings.set(event.finding, { ...moved, absent: true });
        break;
      case "same-as":
        findings.set(event.finding, { ...moved, sameAs: [...base.sameAs, event.of] });
        break;
    }
  }
  // A file holds its events by finding, not by time: its latest is the last of their times sorted.
  const time = events.map((event) => event.time).toSorted().at(-1) ?? "";
  return { findings: [...findings.values()], closed, n: own, time };
}

/** The rows of a review's findings its register still holds, in the register's order: what `check` reads of a stored review. */
export function presentRows(state: ReviewState): readonly Row[] {
  return state.findings
    .filter((finding) => !finding.absent)
    .flatMap((finding) => finding.parts)
    .toSorted((one, other) => one.line - other.line);
}
