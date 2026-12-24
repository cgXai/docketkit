import { processIo } from "./process.ts";
import { registersCommand } from "./registers/command.ts";
import { afterStreamFailure, guardStreams } from "./streams.ts";

/**
 * The entry the launcher (`docketkit`) runs: it only wires the real process. The launcher passes the command as the user
 * ran it first, so that every hint names it as typed; run directly, the entry would take its first argument for that
 * name, so only the launcher runs it.
 */
guardStreams(process.stdout, process.stderr, () => {
  process.exitCode = afterStreamFailure(process.exitCode);
});

/** The real process, its outputs written as they come. */
const io = processIo(process.env, {
  out: (text) => {
    process.stdout.write(text);
  },
  err: (text) => {
    process.stderr.write(text);
  },
});
/** The command as the user ran it, which the launcher passes first, then the arguments it was given. */
const [invoked = "docketkit", ...args] = process.argv.slice(2);
process.exitCode = registersCommand(io, invoked, args);
