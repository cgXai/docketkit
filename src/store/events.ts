/**
 * The events of one review's file in the store: what each `record`, `link` or `close` appended,
 * one JSON object a line, sorted by finding then by number, so that two branches that recorded
 * different findings merge line by line. A file is written only by this tool and read back only
 * exactly as it writes it: a line is refused unless it is the very text the writer would give
 * its event.
 */

import { escaped } from "../escaped.ts";
import { PRINTED, type Row } from "../registers/read.ts";
import { isObject, parsed, rowJson, rowOf } from "../registers/rows.ts";

/** An area's name: a slug of lower-case letters, digits and hyphens. */
const AREA = /^[a-z0-9][a-z0-9-]{0,63}$/u;

/** Text compared in UTF-16 order: -1, 0 or 1. */
export function compared(one: string, other: string): number {
  return Number(one > other) - Number(one < other);
}

/** Whether `day`, written `YYYY-MM-DD`, is a day of the calendar. */
export function isDay(day: string): boolean {
  // The day the parts make is compared with the text itself, which refuses anything around them.
  const parts = /(\d{4})-(\d{2})-(\d{2})/u.exec(day);
  if (parts === null) {
    return false;
  }
  // `setUTCFullYear` takes a year below 100 as it is, where `Date.UTC` would move it to the 1900s.
  const date = new Date(0);
  date.setUTCFullYear(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));
  return date.toISOString().slice(0, 10) === day;
}

/** Whether a text is a review's name: its day, `YYYY-MM-DD`, a day of the calendar, a hyphen, then a slug as an area's name is. */
export function isReview(name: string): boolean {
  return isDay(name.slice(0, 10)) && name.slice(10, 11) === "-" && isArea(name.slice(11));
}

/** Whether a text is an area's name. */
export function isArea(name: string): boolean {
  return AREA.test(name);
}

/** Whether a text is a time as the store writes one, `YYYY-MM-DDTHH:MM:SSZ`: a real second of the calendar, in the very form `toISOString` writes it but for its milliseconds. */
export function isTime(time: string): boolean {
  const date = new Date(time);
  return !Number.isNaN(date.getTime()) && date.toISOString().replace(".000Z", "Z") === time;
}

/** The review a finding's id names: what comes before its first slash, or the whole id for the review's own events. */
export function reviewOf(finding: string): string {
  const slash = finding.indexOf("/");
  return slash === -1 ? finding : finding.slice(0, slash);
}

/** Whether a text is a finding's id: a review's name, a slash, then the row's id, not empty. */
export function isFinding(finding: string): boolean {
  const review = reviewOf(finding);
  // An id with no slash is its own review's name, no longer than it.
  return isReview(review) && finding.length > review.length + 1;
}

/** An event of a review's file. */
export type Event =
  /** A finding's rows as a `record` read them, the first time or once they changed. */
  | { readonly finding: string; readonly n: number; readonly time: string; readonly kind: "row"; readonly parts: readonly Row[] }
  /** A finding its register no longer holds, as a `record` found it. */
  | { readonly finding: string; readonly n: number; readonly time: string; readonly kind: "absent" }
  /** A finding a person said is the same as another, of an earlier review (`link`). */
  | { readonly finding: string; readonly n: number; readonly time: string; readonly kind: "same-as"; readonly of: string }
  /** The review closed, once `check --closed` passed on its stored rows (`close`); its finding is the review's name. */
  | { readonly finding: string; readonly n: number; readonly time: string; readonly kind: "closed" }
  /** The review taken up again by a `record` that changed it after it closed. */
  | { readonly finding: string; readonly n: number; readonly time: string; readonly kind: "reopened" };

/** An event as its line, without its newline, its keys in a fixed order. */
export function eventLine(event: Event): string {
  const head = { finding: event.finding, n: event.n, time: event.time, kind: event.kind };
  switch (event.kind) {
    case "row":
      return JSON.stringify({ ...head, parts: event.parts.map(rowJson) });
    case "same-as":
      return JSON.stringify({ ...head, of: event.of });
    case "absent":
    case "closed":
    case "reopened":
      return JSON.stringify(head);
  }
}

/** The order of a file's lines: by finding, in UTF-16 order, then by number. */
export function byFindingThenNumber(one: Event, other: Event): number {
  const byFinding = compared(one.finding, other.finding);
  return byFinding === 0 ? one.n - other.n : byFinding;
}

/** A file's text: each event's line, sorted, each ending with a newline. */
export function eventsText(events: readonly Event[]): string {
  return events
    .toSorted(byFindingThenNumber)
    .map((event) => `${eventLine(event)}\n`)
    .join("");
}

/** The event a line's value builds, or `undefined` when it is none of the kinds in its shape. */
function eventOf(value: unknown): Event | undefined {
  if (!isObject(value)) {
    return undefined;
  }
  const { finding, n, time, kind } = value;
  if (typeof finding !== "string" || typeof n !== "number" || typeof time !== "string") {
    return undefined;
  }
  const head = { finding, n, time };
  switch (kind) {
    case "row": {
      const parts = value["parts"];
      if (!Array.isArray(parts)) {
        return undefined;
      }
      const rows: Row[] = [];
      for (const item of parts) {
        const row = rowOf(item);
        if (typeof row === "string") {
          return undefined;
        }
        rows.push(row);
      }
      return { ...head, kind, parts: rows };
    }
    case "same-as": {
      const of = value["of"];
      return typeof of === "string" ? { ...head, kind, of } : undefined;
    }
    case "absent":
    case "closed":
    case "reopened":
      return { ...head, kind };
    // Stryker disable next-line ConditionalExpression: an empty default falls off the end of the function, which returns undefined as the default does (a kind of no event is refused either way, store-events.test.ts), and the lint's switch-exhaustiveness-check requires the default; equivalent.
    default:
      return undefined;
  }
}

/**
 * Why an event cannot stand where it is in the file of `review`, or `undefined`: a finding of
 * another review, a review's own event under a finding's id or the reverse, a number not the next
 * of its finding, a time not a real second or before its finding's last, a finding's first event
 * not its rows, a row event whose parts
 * are not the finding's rows in order, a link to itself or to no finding, or a close or reopening
 * out of turn.
 */
function misplaced(event: Event, review: string, last: Event | undefined, closed: boolean): string | undefined {
  const own = event.finding === review;
  const lastKind = last?.kind;
  if (!own && reviewOf(event.finding) !== review) {
    return `the finding ${escaped(event.finding, PRINTED)} is not of the review ${review}`;
  }
  if (own !== (event.kind === "closed" || event.kind === "reopened")) {
    return own ? `the review's own events are closed and reopened, not ${event.kind}` : `${event.kind} is an event of the review's own, not of a finding`;
  }
  if (!own && !isFinding(event.finding)) {
    return `the finding ${escaped(event.finding, PRINTED)} has no row id`;
  }
  if (event.n !== (last?.n ?? 0) + 1) {
    return `number ${String(event.n)}, where its finding's next is ${String((last?.n ?? 0) + 1)}`;
  }
  if (!isTime(event.time) || (last !== undefined && event.time < last.time)) {
    return `the time ${escaped(event.time, PRINTED)} is not a second written YYYY-MM-DDTHH:MM:SSZ at or after its finding's last`;
  }
  if (!own && last === undefined && event.kind !== "row") {
    return `its first event is its rows, not ${event.kind}`;
  }
  switch (event.kind) {
    case "row": {
      const id = event.finding.slice(review.length + 1);
      // A line is a whole number from 1, so that the first part follows 0.
      let before = 0;
      const ordered = event.parts.every((part) => {
        const follows = part.id === id && part.line > before;
        before = part.line;
        return follows;
      });
      return event.parts.length > 0 && ordered ? undefined : "its parts are not the finding's rows, in their order";
    }
    case "same-as":
      return isFinding(event.of) && reviewOf(event.of) !== review ? undefined : `the link ${escaped(event.of, PRINTED)} names no finding of another review`;
    case "closed":
      return closed ? "closed again, never reopened" : undefined;
    case "reopened":
      return closed ? undefined : "reopened, never closed";
    case "absent":
      return lastKind === "absent" ? "absent again" : undefined;
  }
}

/** A review's file as read: its events in its order, or the problems that refuse it. */
export interface EventsRead {
  /** The events, in the file's order, empty when `problems` is not. */
  readonly events: readonly Event[];
  /** One line per problem, `line <n>: …`. */
  readonly problems: readonly string[];
}

/**
 * The events of the file of `review`, read back only exactly as `eventsText` writes them: every
 * line the very text of its event, sorted by finding then number, each finding's numbers from 1
 * and its times in order, each event in its place (`misplaced`). On any problem, no event at
 * all, so that nothing is recorded on a file half understood.
 */
export function readEvents(text: string, review: string): EventsRead {
  const lines = text.split("\n");
  const problems: string[] = [];
  if (lines.pop() !== "") {
    problems.push(`line ${String(lines.length + 1)}: no newline at its end`);
  }
  const events: Event[] = [];
  const lasts = new Map<string, Event>();
  let closed = false;
  for (const [index, line] of lines.entries()) {
    const at = `line ${String(index + 1)}`;
    const value = parsed(line);
    const event = value === undefined ? undefined : eventOf(value.value);
    if (event === undefined || eventLine(event) !== line) {
      problems.push(`${at}: not an event as this tool writes one`);
      continue;
    }
    const previous = events.at(-1);
    if (previous !== undefined && byFindingThenNumber(previous, event) >= 0) {
      problems.push(`${at}: not after the line before it, by finding then number`);
      continue;
    }
    const why = misplaced(event, review, lasts.get(event.finding), closed);
    if (why !== undefined) {
      problems.push(`${at}: ${why}`);
      continue;
    }
    // The review's own events, closed and reopened only, come before every finding's, whose names
    // its name begins, so that `closed` is read only while they last.
    closed = event.kind === "closed";
    lasts.set(event.finding, event);
    events.push(event);
  }
  return problems.length === 0 ? { events, problems } : { events: [], problems };
}
