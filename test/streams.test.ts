import { describe, expect, it } from "vitest";
import { afterStreamFailure, guardStreams } from "../src/streams.ts";

/** A stream whose failure the test raises, and what was written to it. */
function stream(): { readonly on: (event: string, listener: (error: Error) => void) => void; readonly write: (text: string) => void; readonly fail: (error: Error) => void; readonly written: string[] } {
  const listeners: ((error: Error) => void)[] = [];
  // Only a listener of "error" hears a failure, as on a real stream.
  const written: string[] = [];
  return {
    on: (event, listener) => {
      if (event === "error") {
        listeners.push(listener);
      }
    },
    write: (text) => {
      written.push(text);
    },
    fail: (error) => {
      // A stream nobody listens to throws its failure, as Node does.
      if (listeners.length === 0) {
        throw error;
      }
      for (const listener of listeners) {
        listener(error);
      }
    },
    written,
  };
}

/** An error with a system code. */
function coded(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

describe("the output streams", () => {
  it("drop what a closed stdout cannot take, saying nothing and failing nothing", () => {
    const [out, err] = [stream(), stream()];
    let failed = 0;
    guardStreams(out, err, () => (failed += 1));
    out.fail(coded("EPIPE", "write EPIPE"));
    expect([err.written, failed]).toEqual([[], 0]);
  });
  it.each([[coded("EIO", "i/o")], [new Error("i/o")]])("say any other stdout failure in one line, and fail (%s)", (error) => {
    const [out, err] = [stream(), stream()];
    let failed = 0;
    guardStreams(out, err, () => (failed += 1));
    out.fail(error);
    expect([err.written, failed]).toEqual([["error: cannot write to stdout: i/o\n"], 1]);
  });
  it("ignore a failing stderr, which has nowhere to say it", () => {
    const [out, err] = [stream(), stream()];
    let failed = 0;
    guardStreams(out, err, () => (failed += 1));
    err.fail(new Error("gone"));
    expect([err.written, failed]).toEqual([[], 0]);
  });
  it.each([
    [0, 1],
    [1, 1],
    [2, 2],
    [undefined, undefined],
  ])("turn exit code %s into %s once stdout failed", (code, after) => {
    expect(afterStreamFailure(code)).toBe(after);
  });
});

it("a stream nobody listens to throws its failure, as Node does", () => {
  expect(() => {
    stream().fail(new Error("gone"));
  }).toThrow(new Error("gone"));
});
