/** A stream that reports its failures as events. */
export interface ErrorSource {
  /** Listens to the stream's failures. */
  readonly on: (event: "error", listener: (error: Error) => void) => unknown;
}

/**
 * Keeps the command-line contract on the output streams, which fail after the command returned:
 * a closed stdout (`| head`) is not an error and changes no exit code; any other stdout failure is
 * one `error:` line on stderr and an exit code of 1 after a success; a stderr failure is ignored,
 * since there is nowhere left to say it. Never a stack trace: without a listener, Node throws.
 */
export function guardStreams(stdout: ErrorSource, stderr: ErrorSource & { readonly write: (text: string) => unknown }, failed: () => void): void {
  stderr.on("error", () => undefined);
  stdout.on("error", (error) => {
    if ("code" in error && error.code === "EPIPE") {
      return;
    }
    stderr.write(`error: cannot write to stdout: ${error.message}\n`);
    failed();
  });
}

/** The exit code once stdout failed: 1 after a success, unchanged after a failure. */
export function afterStreamFailure(code: number | string | null | undefined): number | string | null | undefined {
  return code === 0 ? 1 : code;
}
