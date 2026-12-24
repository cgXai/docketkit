import { processIo } from "../process.ts";
import { equivalentMutantsCommand } from "./equivalent-mutants.ts";

/**
 * The development check of the register of equivalent mutants, run after Stryker; it is not part of the published
 * package, and only wires the real process.
 */
process.exitCode = equivalentMutantsCommand(
  processIo(process.env, {
    out: (text) => {
      process.stdout.write(text);
    },
    err: (text) => {
      process.stderr.write(text);
    },
  }),
  process.argv.slice(2),
);
