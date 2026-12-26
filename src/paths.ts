import { posix, win32 } from "node:path";

/**
 * Whether `path` is absolute on `platform`, as that system reads it: on Windows a drive's root (`C:\`, `C:/`), a share
 * (`\\server\share`) or a root of the current drive (`\`, `/`); elsewhere a path from `/`. A drive with no root
 * (`C:file`) is relative to that drive's current directory, so it is not absolute. A pure function of both, so that each
 * system's reading is tested on every system; the commands give it `process.platform`.
 */
export function absolute(path: string, platform: NodeJS.Platform): boolean {
  return platform === "win32" ? win32.isAbsolute(path) : posix.isAbsolute(path);
}
