# Changelog

All notable changes are listed here, in the form of [Keep a Changelog](https://keepachangelog.com); versions follow
[Semantic Versioning](https://semver.org).

## [Unreleased]

### Added

- Canonical rows: `docketkit rows <register>` prints a register's findings as JSON Lines of one versioned shape, and
  `status`, `check`, `tsv` and `record` read such a file with `--rows`, so that any other format reaches the checks
  through an adapter that prints them. The reader refuses what it cannot read exactly, each problem on its line.
- A store of findings across reviews, a directory of one append-only JSON Lines file per review
  (`findings/<area>/<year>/<review>.jsonl`): `record` writes a register's findings into it, `link` joins a finding
  to one of an earlier review, `close` records a review closed once `check --closed` passes on it, and `status`,
  `check` and `tsv` read a stored review with `--store`. `history` prints a finding's events, and `query` the
  findings' current state, filtered by area, review, state and owner.
- `export`: the store's findings as JSON Lines, JSON, TSV, CSV, a Markdown table or plain text.

### Changed

- The tool writes the store named to `record`, `link` or `close`; every other command still writes nothing.
- The package declares the systems it runs on, Linux and macOS (`os` in `package.json`), and the README says that
  Windows is not supported: its tests do not all pass there.
- The `docketkit` launcher is a Node script instead of a POSIX shell script, and runs the tool in its own process. It
  refuses a Node older than 22.18 as before, in one line with exit 2. With no `node` on `PATH`, the system's own error
  (`env`'s, exit 127) now replaces the launcher's line and exit 2. Run by a relative path, it names itself in its hints
  by its absolute path. An error the tool does not catch keeps its exit code 1 and its message; its stack trace shows
  one frame of Node's own fewer.

### Fixed

- A write over a directory is refused as one on every system: on Windows, where the system refuses it as access
  denied, it was told as permission denied.
- The package names its command's file as `docketkit` rather than `./docketkit`, the form npm keeps, so that publishing it
  no longer warns that npm cleaned the name.
- A path given is read as absolute as the system reads it: on Windows, a drive's root (`C:\`), a share or a root of
  the current drive, where every path but one from `/` was refused as not absolute.

## [0.1.0-alpha.1] - 2026-12-24

### Added

- The `docketkit` command, with `status`, `check` (and `check --closed`), `tsv` and `normalise`, over a review's
  `REGISTER.md` and its `ROSTER.md` of owners, checked against the commits of git refs and the steps of boards.
- A pre-review alpha: not yet through its full review.
