import { describe, expect, it } from "vitest";
import config from "../vitest.config.ts";

describe("the test configuration", () => {
  // A test's verdict depends on what it checks, never on the machine's load: the time limits only stop a test that hangs,
  // far above any test's run under load, so that a correct change passes however often the checks run.
  it("limits a test and a hook only against a hang, at a minute each", () => {
    expect([config.test?.testTimeout, config.test?.hookTimeout]).toStrictEqual([60_000, 60_000]);
  });
});
