import { describe, expect, it } from "vitest";
import { absolute } from "../src/paths.ts";

describe("an absolute path", () => {
  it.each([
    ["/r/REGISTER.md", "linux", true],
    ["/r/REGISTER.md", "darwin", true],
    ["REGISTER.md", "linux", false],
    ["./REGISTER.md", "darwin", false],
    ["", "linux", false],
    ["C:\\Users\\a b'c\\REGISTER.md", "linux", false],
    ["C:\\Users\\a b'c\\REGISTER.md", "win32", true],
    ["C:/Users/a/REGISTER.md", "win32", true],
    ["\\\\server\\share\\REGISTER.md", "win32", true],
    ["/r/REGISTER.md", "win32", true],
    ["C:REGISTER.md", "win32", false],
    ["REGISTER.md", "win32", false],
    ["", "win32", false],
  ] as const)("reads %j on %s as absolute: %s", (path, platform, expected) => {
    expect(absolute(path, platform)).toBe(expected);
  });
});
