/**
 * A character a terminal or a reader does not show as itself: a control (C0, DEL, C1), a format
 * character (a direction mark or override, a zero-width one, a tag), a line or paragraph
 * separator, or half of a surrogate pair left alone. Tested on one code point at a time, so
 * unanchored.
 */
const UNSHOWN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]/u;

/**
 * Untrusted text written whole so that it reads back exactly and shows as written: a backslash
 * doubled, and each character of `UNSHOWN` written as `\uXXXX`, one per UTF-16 unit (a pair for a
 * character beyond the first plane), so that it can neither drive the terminal, forge a second
 * line, nor reorder or hide what the line shows, and two texts that differ never read the same.
 * The one rule of the package's messages (`escaped`) and of its TSV fields (`tsvField`).
 */
export function shown(text: string): string {
  return Array.from(text, (character) => {
    if (character === "\\") {
      return "\\\\";
    }
    if (!UNSHOWN.test(character)) {
      return character;
    }
    return character
      .split("")
      .map((unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`)
      .join("");
  }).join("");
}

/** Untrusted text in a message (another program's error, a file's name): cut to `max` UTF-16 units, then `shown`. */
export function escaped(text: string, max: number): string {
  return shown(text.slice(0, max));
}

/** Whether `text` holds a character `shown` writes as its code. */
export function holdsUnshown(text: string): boolean {
  return UNSHOWN.test(text);
}
