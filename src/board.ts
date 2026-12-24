/**
 * The reader of a board: a JSON list of cards, each with its number and its steps' titles in order, which `--board`
 * names so that a register's `step #N M` can be matched with the step it files.
 */

/** A board's step titles, in order, by card number. */
export type Steps = ReadonlyMap<number, readonly string[]>;

/**
 * Whether `value`, a parsed JSON value, is an object, neither `null` nor a list: of the values JSON gives, only objects
 * and lists are instances of `Object`, `null` not one.
 */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return value instanceof Object && !Array.isArray(value);
}

/** The titles of `tasks`, a card's steps, or `undefined` when they are not a list of titled steps. */
function titles(tasks: unknown): readonly string[] | undefined {
  if (tasks === undefined) {
    return [];
  }
  if (!Array.isArray(tasks)) {
    return undefined;
  }
  const list: readonly unknown[] = tasks;
  const read: string[] = [];
  for (const task of list) {
    if (!isRecord(task) || typeof task["title"] !== "string") {
      return undefined;
    }
    read.push(task["title"]);
  }
  return read;
}

/**
 * The steps of the board `text`, by card number, or `undefined` when it is not a board: not JSON,
 * no list of cards, a card without a whole number or twice, or a step without its title.
 */
export function boardSteps(text: string): Steps | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    // Not JSON: `parsed` stays `undefined`, which is no board either.
  }
  if (!isRecord(parsed) || !Array.isArray(parsed["cards"])) {
    return undefined;
  }
  const cards: readonly unknown[] = parsed["cards"];
  const steps = new Map<number, readonly string[]>();
  for (const card of cards) {
    if (!isRecord(card) || !Number.isInteger(card["id"])) {
      return undefined;
    }
    const id = Number(card["id"]);
    const read = titles(card["tasks"]);
    if (read === undefined || steps.has(id)) {
      return undefined;
    }
    steps.set(id, read);
  }
  return steps;
}
