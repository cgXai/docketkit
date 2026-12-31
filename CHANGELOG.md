# Changelog

All notable changes are listed here, in the form of [Keep a Changelog](https://keepachangelog.com); versions follow
[Semantic Versioning](https://semver.org).

## [Unreleased]

## [0.1.0-alpha.1] - 2026-12-31

### Added

- The `docketkit` command, with `status`, `check` (and `check --closed`), `tsv` and `normalise`, over a review's
  `REGISTER.md` and its `ROSTER.md` of owners, checked against the commits of git refs and the steps of boards.
- Canonical rows: `docketkit rows <register>` prints a register's findings as JSON Lines of one versioned shape, and
  `status`, `check`, `tsv` and `record` read such a file with `--rows`, so that any other format reaches the checks
  through an adapter that prints them. The reader refuses what it cannot read exactly, each problem on its line.
- A store of findings across reviews, a directory of one append-only JSON Lines file per review
  (`findings/<area>/<year>/<review>.jsonl`): `record` writes a register's findings into it, `link` joins a finding
  to one of an earlier review, `close` records a review closed once `check --closed` passes on it, and `status`,
  `check` and `tsv` read a stored review with `--store`. `history` prints a finding's events, and `query` the
  findings' current state, filtered by area, review, state and owner.
- `export`: the store's findings as JSON Lines, JSON, TSV, CSV, a Markdown table or plain text.
- The tool writes only the store named to `record`, `link` or `close`; every other command writes nothing.
- The package runs on Linux, macOS and Windows, each of which its tests run on, and declares them (`os` in
  `package.json`). A path given is read as absolute as each system reads it.
- The `docketkit` launcher is a Node script, which npm runs through its first line or its command shim. It refuses a
  Node older than 22.18 in one line with exit 2, and names itself in its hints by its absolute path.
- A pre-review alpha: not yet through its full review.
