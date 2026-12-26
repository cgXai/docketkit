# docketkit

> **Pre-review alpha (0.1.0-alpha.1).** This release has not been through its full review yet. It has passed its
> type check, lint and tests, a mutation run with no surviving mutant, and three independent read-only reviews (of
> breakage, of this README, and of its cleaning for publication), then a review of their fixes. Expect breaking
> changes before 0.1.0, which comes after the full review.

`docketkit` reads the **register** of a code review: a Markdown table with one row per finding and the way each one closes. It checks each row against your git history and answers three questions:

- which findings landed;
- which are still open, and whether each open one has an active owner;
- whether the review is over.

It never writes a register or a commit. The one thing it writes is a **store** of findings that you name to `record`, `link` or `close`. Every other command writes nothing.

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

To use it on registers written another way, either rewrite them first or write an adapter that prints canonical rows (below). `normalise` proposes a canonical form for common loose spellings. It reads one register at a time and keeps nothing between runs. It writes nothing.

## Canonical rows: the door for other formats

Every check reads one row shape, the **canonical row**. A Markdown register is read into these rows, and any other format can reach the checks by writing them too.

- `docketkit rows <register>` prints a register's rows. It refuses a register with a problem, printing the problems and no row.
- `status`, `check`, `tsv` and `record` read such a file instead of a register when given `--rows`.

A rows file is JSON Lines, UTF-8, each line ending with a line feed. Its first line is a header, then each row follows:

```text
{"format":"docketkit-rows","version":1,"skipped":[]}
{"id":"F1","line":3,"owner":"alice","disposition":{"kind":"commit","subject":"fix(parser): refuse a tab"},"commits":[],"after":[],"beside":[]}
```

- `skipped`: the lines of the tables the register's reader skipped, increasing. `check` names each one.
- `id`: the finding's id, not empty. An id repeated on adjacent rows names parts of one finding. The same id anywhere else is refused.
- `line`: the row's line in its source, a whole number from 1, each row's after the row's before it.
- `owner`: a text, not empty, or `null`.
- `disposition`: an object, one of `{"kind":"open"}`, `{"kind":"commit","subject":…}`, `{"kind":"step","card":…,"step":…}` with an optional `"quote"`, `{"kind":"rejected","reason":…}`, `{"kind":"waits","what":…}` or `{"kind":"unread","text":…}`. It must be one a register can write: its written form must read back as the same disposition, and an `unread` text must be in none of the forms.
- `commits`: the cells of the register's commit columns. `after`: the cells right of the disposition. `beside`: every other cell, in order. Each is a list of texts.

The reader refuses whatever it cannot read exactly, one line per problem with its line in the file: an unknown key, a missing key or a field of another type; another format or version; an empty line; a carriage return; a last line with no line feed. A rows file may be up to 8 MiB. It reads duplicate keys in one object as JSON does, keeping the last.

`check --rows` reads a register's rows exactly as `check` reads the register: the tests run every command over both and compare what they print. The one difference is the hint for a row out of form, which points to `--help` rather than to `normalise`, since `normalise` reads only Markdown.

## The store: findings across reviews

A store is a directory you name, holding one file per review. It is plain text, made to be committed and reviewed like code, and needs no database, server or dependency. One store serves a project: each area is a folder inside it.

```text
<store>/
  docketkit-store.json              {"format":"docketkit-store","version":1}
  findings/
    <area>/                         lower-case letters, digits and hyphens
      <year>/                       the review's year
        <review>.jsonl              one file per review, YYYY-MM-DD-<name>.jsonl
```

- **Ids:** a finding is `<review>/<row id>`, for example `2026-12-23-parser/F1`. It is the same finding as long as its review's register keeps that id. A finding seen again in a later review is joined to the earlier one only by `link`, which a person runs: the tool never guesses one from the text.
- **Events:** only `record`, `link` and `close` write a review's file. They add lines and never change one. Each line is one event: a finding's rows as recorded, a finding absent from its register, a link, the review closed or reopened. The lines are kept sorted by finding and then by event number, so two branches that recorded different findings merge line by line.
- **State:** the current state is derived from the events every time. A finding its register no longer holds is `absent`, never taken as fixed.
- **Time:** the tool reads no clock. `record`, `link` and `close` take the time as `--at <YYYY-MM-DDTHH:MM:SSZ>`, as `date -u +%FT%TZ` prints it, and refuse a time before the review's last event.
- **Reading:** every file is read whole, exactly as the tool writes it, for every command. Anything else in the tree is refused and named: a file left beside another by a write that stopped, a review found in two areas, a line out of order. A review's file may be up to 8 MiB, some 35 times the 230 KB of a review of 200 findings at six events each.
- **No index:** on generated data the size of two years of reviews (50,000 findings and 300,000 events in 250 files), a scan of the whole store took 0.53 s and 32 MB of memory. That was measured on 2026-12-24 with Node 22.23.4, by a bench script that reads this layout. It was not measured with this tool's own `query`, which reads every file the same way.

| Command | What it does |
|---|---|
| `docketkit record --store <dir> --at <time> [--rows] [--accept-absent] <area> <review> <register>` | Reads a register (or a rows file), refusing it on any problem as `check` does. Then it records every finding that is new, changed or back, and every finding the register no longer holds as absent. It writes nothing when nothing changed. Without `--accept-absent`, it refuses a read that would make more than half of the review's findings absent: that is usually a file emptied or misread. It begins a store in a directory that is missing or empty. |
| `docketkit link --store <dir> --at <time> <finding> <earlier finding>` | Records that a finding is the same as one of an earlier review. |
| `docketkit close --store <dir> --at <time> [<options>] <review> <roster> <checkout> <ref> [<checkout> <ref>]...` | Runs `check --closed` on the review's findings as last recorded and, when it passes, records the review closed. A later `record` that changes the review reopens it. |
| `docketkit status`, `check` or `tsv` with `--store <dir>` | Reads the review named, for example `2026-12-23-parser`, from the store instead of a register. |
| `docketkit history --store <dir> <finding>` | Prints a finding's events, and its review's closings and reopenings, in time order, as TSV. |
| `docketkit query --store <dir> [--area <area>] [--review <review>] [--state <state>] [--owner <owner>]` | Prints one TSV line per part of each finding that matches every filter given. The state is `absent` or the disposition's kind, as a person decided it. Whether a commit landed is a fact of git, which `check` reads every time it runs: the store never records it. |
| `docketkit export --store <dir> --format <format> [<filters>]` | Prints what `query` selects, every field of it, as `jsonl`, `json`, `tsv`, `csv`, `markdown` or `txt`. |

The export formats:
- `jsonl`, `json`: one object per finding part, its keys in a fixed order, the links and cells as lists.
- `tsv`: a header, then each field escaped whole, as everything the tool prints, with a list's items on lines of their own inside a field.
- `csv`: RFC 4180, its lines ending with CRLF, a field quoted when it holds a comma, a quote or a line break. A field opening with `=`, `+`, `-` or `@` is written as it is, and a spreadsheet may run it as a formula: open an export from a register you do not trust as text.
- `markdown`: a GFM table, each cell escaped as the tool prints untrusted text, its pipes escaped, and a list's items separated by `<br>`.
- `txt`: one line per finding part, for a person to read.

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
- [x] Canonical rows (`rows`, `--rows`): any other format reaches the checks through an adapter you write that prints them, and a register's rows read exactly as the register does.
- [x] A store of findings across reviews (`record`, `link`, `close`, `history`, `query`): ids that stay stable, an append-only history, and links between reviews written by a person.
- [x] Exports of the store as JSON Lines, JSON, TSV, CSV, Markdown and plain text.
- [x] Writes only the store you name to `record`, `link` or `close`, each file replaced whole so that no reader meets half of one. The only git commands it runs are `log`, `show` and `rev-parse`.

### Planned, not designed yet

There are no dates and no promise.

- [ ] Configurable column names and disposition vocabulary, in a mapping you write, which becomes what `normalise` applies.
- [ ] A SARIF adapter, behind the same door as the Markdown reader.
- [ ] Exports as YAML and TOML.

## Install and try it (about 15 minutes)

You need Node 22.18 or later, and git 2.24 or later: the tool passes `--end-of-options` to git.

It runs on Linux and macOS, which its tests run on, and its `package.json` names them in its `os` field. Windows is
not supported: the `docketkit` command is a POSIX shell script.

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
| `docketkit rows <register>` | Prints the register's findings as canonical rows, which `--rows` reads. |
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
- **One reader behind the door:** for each register of the tests, every command prints the same over the register, over its rows (`--rows`) and over its review recorded in a store (`--store`). Only the file named and the hint for a row out of form differ.
- **The store's files** are read back only exactly as the tool writes them, and the tests write each refusal the reader names.

## Develop

```sh
pnpm install --frozen-lockfile
pnpm check        # typecheck, lint, tests with coverage
pnpm mutants      # Stryker, then the register of equivalent mutants
```

## License

Licensed under either of [Apache License, Version 2.0](LICENSE-APACHE) or [MIT license](LICENSE-MIT), at your option. Unless you explicitly state otherwise, any contribution you intentionally submit for inclusion in this work, as defined in the Apache-2.0 license, is dual licensed as above, without any additional terms or conditions.
