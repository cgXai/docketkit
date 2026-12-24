import { describe, expect, it } from "vitest";
import { escaped, holdsUnshown, shown } from "../src/escaped.ts";

describe("escaped", () => {
  it("keeps printable text and quotes as they are, and doubles a backslash", () => {
    expect(escaped(`ps: "x" \\ é ✓ ~ \u{1f600}`, 100)).toBe(`ps: "x" \\\\ é ✓ ~ \u{1f600}`);
  });
  it("writes every control character as \\uXXXX: C0, DEL and C1, at both ends of each range", () => {
    expect(escaped("a\u0000b\nc\r\u001b[2J\u001f 0\u007e\u007f\u0080\u009f\u00a0", 100)).toBe("a\\u0000b\\u000ac\\u000d\\u001b[2J\\u001f 0~\\u007f\\u0080\\u009f\u00a0");
  });
  it("cuts to max units before escaping, so an escape is never cut in half", () => {
    expect(escaped("abc\ndef", 4)).toBe("abc\\u000a");
    expect(escaped("abc\ndef", 3)).toBe("abc");
    expect(escaped("ab\\c", 3)).toBe("ab\\\\");
    expect(escaped("", 3)).toBe("");
  });
  it("writes each format character as its code, one per UTF-16 unit beyond the first plane", () => {
    expect(escaped("a\u202eb\u200bc\u00add\u061c\ufeff\u206a\u{e0001}e", 100)).toBe("a\\u202eb\\u200bc\\u00add\\u061c\\ufeff\\u206a\\udb40\\udc01e");
  });
  // A line or paragraph separator breaks a line in many readers, and a cut can leave half a pair.
  it("writes the line and paragraph separators and a lone surrogate as their codes", () => {
    expect([escaped("a\u2028b\u2029c\ud800", 100), escaped("x\u{1f600}", 2)]).toEqual(["a\\u2028b\\u2029c\\ud800", "x\\ud83d"]);
  });
  // A text holding the six characters `\u202e` and one holding U+202E never read the same.
  it("never writes two different texts alike", () => {
    expect([escaped("\\u202e", 20), escaped("\u202e", 20)]).toEqual(["\\\\u202e", "\\u202e"]);
  });
});

describe("shown", () => {
  it("writes the whole text by the same rule, cutting nothing", () => {
    const text = `${"x".repeat(300)}\u202e\\`;
    expect(shown(text)).toBe(`${"x".repeat(300)}\\u202e\\\\`);
  });
});

describe("holdsUnshown", () => {
  it.each([
    ["/r/a.md", false],
    ["/r/a\\b é.md", false],
    ["/r/a\nb.md", true],
    ["/r/a\u200bb.md", true],
    ["/r/a\u2028b.md", true],
    ["/r/a\ud800.md", true],
  ])("tells whether %j holds a character it would write as its code: %s", (text, holds) => {
    expect(holdsUnshown(text)).toBe(holds);
  });
});
