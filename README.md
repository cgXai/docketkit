# docketkit

> **Pre-review alpha (0.1.0-alpha.1).** This release has not been through its full review yet. It has passed its
> type check, lint and tests, a mutation run with no surviving mutant, and three independent read-only reviews (of
> breakage, of this README, and of its cleaning for publication), then a review of their fixes. Expect breaking
> changes before 0.1.0, which comes after the full review.

`docketkit` reads the **register** of a code review: a Markdown table with one row per finding and the way each one closes. It checks each row against your git history and answers three questions:

- which findings landed;
- which are still open, and whether each open one has an active owner;
- whether the review is over.

It writes nothing: not a register, not a commit, not a file.

## What a register is

A register is a Markdown file, usually one per review, holding a GFM table:

```markdown
| Id | Owner | Disposition                         | Commit | Note            |
|----|-------|-------------------------------------|--------|-----------------|
| F1 | alice | commit fix(parser): refuse a tab    |        |                 |
| F2 | bob   | open                                |        |                 |
| F3 |       | step #12 4 "measure the cold start" |        | filed for later |
| F4 | alice | rejected: the old format is gone    |        |                 |
| F5 | carol | waits: the vendor's answer          |        |                 |
```

- The table needs an `Id` and a `Disposition` column. Their header names are matched without regard to case. `Owner` is optional.
- An id repeated on adjacent rows names parts of one finding, each with its own disposition. The same id anywhere else is refused.

Each disposition is written in one of five forms, exactly and in lower case. Anything else, an empty cell included, is out of form. `status` lists such a row as open, and `check` refuses it, pointing at `normalise`.

| Form | Means | Passes `check` | Passes `check --closed` |
|---|---|---|---|
| `open` | not done yet | if its owner is active | never |
| `commit <subject>` | fixed by the commit with exactly this subject | if that subject is on one of the refs you name | same |
| `step #<card> <step> ["<words>"]` | filed as a step of a planning board | if a board you name holds that step and its title opens with the quoted words | same |
| `rejected: <reason>` | not to be fixed, for that reason | yes | yes |
| `waits: <what>` | blocked on something outside the review | if its owner is active | never |

A commit is matched by its whole subject, exactly, on the history of each ref. It is never matched by a hash: a hash changes with every rebase, while a subject only changes when someone means to change it.

### The other columns count too

The other columns are not dispositions, but `check` reads them.

- **A `Commit` column** (`Commit`, `Commits`, `Fix commit` or `Fix commits`) may cite the fix, or quote the step's words.
- **Any cell saying the fix has not landed** keeps the row open: "not landed", "reverted" or "pending merge", for example.
- **A cell naming only a part of the finding** keeps the row open, a rejected row included: "half", "the rest", or lettered parts such as `b:`. Split such a row into one row per part.
- **A commit hash in a cell** keeps the row open unless git resolves it on one of your refs. A hash right after `at` or `absent from` is read as a reference, not a citation.

### Steps on a board

A step's words can be quoted:
- in the disposition itself;
- or at the start of a cell to its right, or of a `Commit` column.

When the words are quoted in several of those places, every quote must agree. Each quote must be at least 3 words long, or the whole title, and must open no other step of the same card.

### The roster

A **roster** says who can still act on a finding:

```markdown
| Owner | State  |
|-------|--------|
| alice | active |
| bob   | closed |
```

- A roster holds one table whose header opens with `Owner` and `State`, in that case and order. Other columns are ignored.
- Each owner appears once, as `active` or `closed`.
- An open or waiting row whose owner is missing, closed or not on the roster has **no active owner**.

## Input format: fixed in this alpha

The formats above are the tool's own, and this alpha imposes them. You cannot configure them:
- the register's table, with its `Id` and `Disposition` columns and the other column names it reads;
- the five disposition forms, exactly and in lower case;
- the roster's `Owner` and `State` header;
- the commit subject as the only link between a finding and its fix.

To use it on registers written another way, rewrite them first. `normalise` proposes a canonical form for common loose spellings. It reads one register at a time and keeps nothing between runs. It writes nothing.

What a later version may change is listed under "Planned, not designed yet" below.

## What exists and what is planned

### Exists in this alpha

Each line is held by the tests (see "Guarantees and how they are checked").

- [x] `status`: counts and lists the rows landed, open, without an active owner, filed and rejected.
- [x] `check`: exits 1 with one line per row that has no way to close, and 0 otherwise.
- [x] `check --closed`: fails every row still open or waiting, too.
- [x] `tsv`: one escaped, tab-separated line per row, with a landed row's date and ref.
- [x] `normalise`: proposes the canonical form of a loosely written row, and writes nothing.
- [x] The five disposition forms: `open`, `commit <subject>`, `step #<card> <step>`, `rejected: <reason>` and `waits: <what>`.
- [x] The roster, and an open or waiting row held to an active owner.
- [x] A commit matched by its whole subject on the history of the refs you name, never by a hash.
- [x] `--since`: a commit found only before that day is ambiguous.
- [x] A step filed only where a board you name holds it, with its quoted words.
- [x] The other columns read for a commit not landed, or for a part of a finding.
- [x] Exit codes: 0 on success, 1 when the register fails, 2 for a usage error. Every error is one `error:` line, with a hint that runs as printed.
- [x] Untrusted text is escaped and bounded in everything it prints.
- [x] Reads only. Its interface to the system has no call that writes a file, and the only git commands it runs are `log`, `show` and `rev-parse`.

### Planned, not designed yet

There are no dates and no promise.

- [ ] Configurable column names and disposition vocabulary, in a settings file.
- [ ] Other formats, through an adapter you write that prints the tool's own rows.
- [ ] A store of findings across reviews, with ids that stay stable from one review to the next, that you can query.

## Install and try it (about 15 minutes)

You need Node 22.18 or later, and git 2.24 or later: the tool passes `--end-of-options` to git.

```sh
npm install -g docketkit        # or run it in place: npx docketkit --help
```

This demo works in an empty directory:

```sh
git init -q -b main
git -c user.name=demo -c user.email= commit -q --allow-empty -m "fix(parser): refuse a tab"
printf '%s\n' '| Id | Owner | Disposition |' '|---|---|---|' '| F1 | alice | commit fix(parser): refuse a tab |' '| F2 | bob | open |' > REGISTER.md
printf '%s\n' '| Owner | State |' '|---|---|' '| alice | active |' '| bob | closed |' > ROSTER.md
docketkit status "$PWD/REGISTER.md" "$PWD/ROSTER.md" "$PWD" main
docketkit check "$PWD/REGISTER.md" "$PWD/ROSTER.md" "$PWD" main
```

`status` prints the following and exits 0:

```text
landed 1, open 1, no active owner 1, filed 0, rejected 0
landed F1 alice commit fix(parser): refuse a tab
open F2 bob open
no active owner F2 bob (closed)
```

`check` prints `line 4 F2: open: bob is closed`, then a one-line `error:` summary on stderr, and exits 1.

To get `check` to exit 0, either give F2 to alice, or commit its fix and write `commit <its subject>` in its Disposition cell.

The register, roster and checkout paths must be absolute, so that every hint the tool prints runs as printed from any directory. A board's path is different: it is a path inside its ref.

## Commands

| Command | What it does |
|---|---|
| `docketkit status [<options>] <register> <roster> <checkout> <ref> [<checkout> <ref>]...` | Counts the rows landed, open, without an active owner (a subset of open), filed and rejected, then lists them, each open row with its reason. Rows are counted, so a finding in parts counts once per part. |
| `docketkit check [<options>] [--closed] <register> <roster> <checkout> <ref> [<checkout> <ref>]...` | Exits 1 with one line per row that has no way to close, else one line and exit 0. With `--closed`, every open or waiting row fails too: the review is over only when this exits 0. |
| `docketkit tsv [<options>] <run> <register> <roster> <checkout> <ref> [<checkout> <ref>]...` | Prints a header line, then one tab-separated line per row: `<run>` as given, id, owner, state (`landed`, `filed`, `ambiguous`, `rejected` or `open`) and, for a landed row, its committer date and the first checkout and ref that hold it. Each field is escaped whole, never cut. |
| `docketkit normalise <register> <checkout>` | Proposes the canonical form for rows written loosely: an empty cell, `applied`, `fixed`, `landed`, `approved`, `rejected`, `deferred`. It resolves cited hashes in `<checkout>`. It prints proposals only: it never guesses a subject and never writes the register. |
| `docketkit --help` | Prints the usage. |

Options:

- `--since <YYYY-MM-DD>`: a commit whose committer date is before that day lands nothing, and a subject found only before it is `ambiguous`. Give the review's date.
- `--board <checkout> <ref> <path>`: reads a board with `git show <ref>:<path>` in `<checkout>`. You can repeat it. With no board named, no step is filed.

A board is JSON: `{"cards": [{"id": 12, "tasks": [{"title": "…"}]}]}`. Step N is the N-th task of its card.
- `tasks` is optional.
- Other fields are ignored.
- Each `id` is a whole number, given once.

A board in any other shape is an error. Any planning tool that can export this shape works.

## What it refuses

The tool refuses what it cannot read exactly, rather than half-reading it. Each problem is one line on stdout, with its line number where a line is at fault, then one `error:` summary on stderr. Untrusted text is escaped and cut to a bounded length, so that it can neither drive the terminal nor forge a line.

In a register:
- no table with both an `Id` and a `Disposition` column;
- a table with one of them but not the other, or with no row;
- a header naming a column twice;
- a row whose cell count differs from its header's, or a row with no id;
- a table inside a block quote or a list item, or indented four columns;
- lines opening with a pipe that form no table;
- a fence opened inside an HTML block;
- a fence never closed above a line opening with a pipe;
- a line opening with `<` that holds a pipe under a table;
- another table holding a state not settled, such as `open`, `pending` or `not landed`. Other tables are skipped, and `check` names each one it skips.

In a roster:
- anything other than one table opening with `Owner` and `State`;
- a state other than `active` or `closed`;
- an owner named twice, or left empty.

Exit codes:

| Code | Means |
|---|---|
| 0 | success |
| 1 | a file, git or a board could not be read, or a file holds a problem, or `check` found rows with no way to close |
| 2 | usage error: one line, `error: … (see: <the command as you ran it> --help)`. The launcher also exits 2 when no Node 22.18 or later is on `PATH`. |

## Guarantees and how they are checked

- **Coverage:** the tests cover 100% of lines, branches, functions and statements (`pnpm test`). The two entry points are excluded, since they only wire the real process. The launcher has its own suite.
- **Mutants:** no mutant survives. `pnpm mutants` runs Stryker, then checks each mutant disabled as equivalent against `mutants-equivalent.txt`, which gives the reason for each.
- **Static checks:** strict TypeScript, and ESLint with zero warnings (`pnpm typecheck`, `pnpm lint`).
- **Real git:** the end-to-end tests run the launcher against a real git repository whose path holds a space and a quote.
- **This README:** a test runs the demo above and compares what it prints.

## Develop

```sh
pnpm install --frozen-lockfile
pnpm check        # typecheck, lint, tests with coverage
pnpm mutants      # Stryker, then the register of equivalent mutants
```

## License

Licensed under either of [Apache License, Version 2.0](LICENSE-APACHE) or [MIT license](LICENSE-MIT), at your option. Unless you explicitly state otherwise, any contribution you intentionally submit for inclusion in this work, as defined in the Apache-2.0 license, is dual licensed as above, without any additional terms or conditions.
