# sqlite

A port of [SQLite](https://sqlite.org) to the language Rattle: an embedded SQL database that reads and writes the same
files as SQLite, with no C. A program with the C library can use a file at the same time.

The port follows **SQLite 3.55.0**, released on 2026-12-07 with the source id `c63252be05c6`.

## The parts of the port

The port is large, so it grows package by package. Each folder of `packages/` is one package, published under the scope
`rattlebell` as `@rattlebell/<folder>`; its crate name is `rattlebell__<folder>`. The column "Builds on" names the
direct dependencies of a package, without the prefix `sqlite_`, and `scripts/check.sh` compares it with the manifests.
"Ready" means that a package is complete at version 0.1.0 and waits for its release.

| Package            | What it holds                                                                             | Builds on              | State   |
| ------------------ | ----------------------------------------------------------------------------------------- | ---------------------- | ------- |
| `sqlite_vfs`       | the file system trait, over the files of Linux and in memory: files, locks, clock, random | none                   | ready   |
| `sqlite_format`    | the file format: records, pages, cells; of texts white space, starts, name bytes, quotes  | none                   | ready   |
| `sqlite_pager`     | page cache, transactions, savepoints, rollback journal, recovery, locks, WAL mode         | vfs, format, wal       | ready   |
| `sqlite_btree`     | tables and indexes as trees: cursors, balancing, freelist, auto-vacuum, integrity check   | pager, format          | ready   |
| `sqlite_syntax`    | tokenizer and parser of the SQL dialect, the syntax tree and its way back to SQL          | format                 | ready   |
| `sqlite_schema`    | the schema in memory, name resolution, DDL, views, triggers and foreign keys as declared  | format, syntax, vm, functions | ready   |
| `sqlite_vm`        | the program of a statement and its execution, virtual tables, sorting                     | btree, pager, vfs, format | ready   |
| `sqlite_planner`   | statements to programs: indexes, statistics, joins, triggers, foreign keys, windows       | schema, functions, vm, syntax, format | ready   |
| `sqlite_functions` | scalar, aggregate, and window functions, dates, the registry that finds a function        | vm, format             | ready   |
| `sqlite_json`      | the JSON functions, JSON5 and JSONB, `json_each` and `json_tree`                          | functions, vm, format  | ready   |
| `sqlite_wal`       | the write-ahead log that connections share: frames, index, recovery, checkpoints          | vfs, format            | ready   |
| `sqlite_fts5`      | full text search: FTS5 and `fts5vocab`, tokenizers, the query language, `bm25`, `snippet` | functions, vm, format  | ready   |
| `sqlite_rtree`     | the R-tree with queries by a program, and the polygons of Geopoly with their functions    | functions, vm, syntax, format | ready   |
| `sqlite`           | the package a program uses: connections, statements, typed rows, transactions, settings   | btree, format, fts5, functions, json, pager, planner, rtree, schema, syntax, vfs, vm | ready   |

A database in WAL mode is shared as in SQLite: any number of `Pager`s and of programs with the C library read it while
one of them writes.

- **Contracts and proofs come package by package.** A package that has them holds the folder `specs/`, and its README
  says what is proven. No theorem covers what any other function returns, also where `bell check`, the verified build of
  bell, accepts its package.
- **Versions start at 0.1.0.** Under 0.x a minor version may break the API.

## Using a version early

bell holds a version younger than 72 hours back. To take these packages at once, add this line to the root manifest of
your project, the `rattlebell.json` you run `bell install` in:

```json
"minimumReleaseAgeExclude": ["rattlebell__*"]
```

rattlebell.com proves each published version itself, with the compiler releases of the Rattle Foundation. bell installs a
version only after the platform accepted it with the release your project pins under `rattle`, or with the newest one
where it pins none. To take a version the platform has not answered for yet, add the package with `--unsafe`, such as
`bell add @rattlebell/sqlite_btree --unsafe`, and each package it requires that waits too.
[Platform checks](https://rattlebell.com/docs/platform-checks) says what the platform checks and what an install takes.

Inside this repository every package reaches the build by path, so neither hold applies here.

## Layout

| Path                              | What it holds                                                                             |
| --------------------------------- | ----------------------------------------------------------------------------------------- |
| `packages/<name>`                 | a package: manifest, `LICENSE`, `README.md`, `CHANGELOG.md`, `src/`                       |
| `packages/<name>/specs`           | the words of the contracts of a package, where it states any                              |
| `packages/<name>/lemmas`          | what follows from these words, of which `Laws.antt` is for the proofs of other packages   |
| `packages/<name>/proofs`          | the loop invariants, the written proofs, and the tactic that proves every other goal      |
| `tests`                           | `test_program`, the one private test program of every package                             |
| `tests/<name>`                    | the private crate with the checks of one package against known answers                    |
| `tests/support`                   | the private crate with what the checks of several packages share                          |
| `scripts/check.sh`                | the check that builds and tests, the same on a machine and in CI                          |
| `scripts/check-against-sqlite.sh` | the check against the `sqlite3` of SQLite and by its public tests, on a machine and in CI |
| `scripts/run-public-tests.sh`     | runs the public tests of SQLite through `sqlite`, as the last step of the check above     |
| `scripts/check-verified-build.sh` | the verified build of every package and the test program, the same on a machine and in CI |
| `scripts/benchmark.sh`            | measures `sqlite` against the C library, for the table in its README; no check runs it    |
| `scripts/write-grammar.sh`        | writes the grammar of `sqlite_syntax` from the source of SQLite                           |
| `scripts/benchmark`               | the cases of `scripts/benchmark.sh` and what runs them, with its tests                    |
| `scripts/grammar`                 | what `scripts/write-grammar.sh` makes of the tables of Lemon                              |
| `scripts/interop`                 | the cases of `scripts/check-against-sqlite.sh` and what runs them, with its tests         |
| `scripts/public-tests`            | the readers of the public tests, what runs them, and the lists of what fails and passes   |
| `scripts/release`                 | the changelog and the title check of a pull request, with their tests                     |
| `scripts/rules`                   | the rules of CONTRIBUTING.md that `scripts/check.sh` holds, with their tests              |
| `scripts/text`                    | how `rules`, `grammar`, and `public-tests` read past comments and blocks, with its tests  |
| `scripts/test-folder.mjs`         | the folder that a test of the scripts works in                                            |
| `package.json`                    | pins the bell that builds, tests, proves, and publishes, on every machine and in CI       |
| `.tool-versions`                  | pins Node.js and pnpm                                                                     |

`tests/rattlebell.json` pins the compiler of the whole repository under `rattle`, a release of the Rattle Foundation such
as `rattle-foundation@0.1.0-preview.3`, and `tests/rattlebell.lock` holds its integrity. To renew the pin, run
`bell toolchain install <release>` and then `bell install`, both in `tests/`.

## Checking it on your machine

You need Node.js and pnpm in the versions of `.tool-versions`. On x86-64 Linux, whose processor needs AVX2, the compiler
and the test program run on the machine itself, the compiler in Docker where `python3` is missing or older than 3.11. On
another machine, such as a Mac, both run in Docker. bell fetches the compiler that the lock names with the first build.

```sh
pnpm install --frozen-lockfile
pnpm run check
```

`pnpm-lock.yaml` holds the integrity of bell.

`pnpm run check` is `scripts/check.sh`, whose header says what it holds. bell runs no `#[test]` functions, so the tests
are a program: the first failed assertion ends it.

A second check holds the packages against the real `sqlite3`: each program reads what the other wrote, page by page and
row by row, recovers from its crash, respects its locks, works over one write-ahead log at the same time, finds the same
faults in a damaged file, and takes and refuses the same statements with the same messages.

```sh
scripts/check-against-sqlite.sh
```

It runs on x86-64 Linux alone, and fetches `sqlite3` and the source of SQLite from sqlite.org on its first run, of which
it compiles a second one with a C compiler and `make`; the header of the script says how to name a `sqlite3` that is
there already. On another machine, the run of CI on your pull request gives the verdict.

The verified build is a third check:

```sh
scripts/check-verified-build.sh
```

The header of the script says what it runs. It needs what a build needs, and the proof kit of the compiler, which bell
fetches with the first proof: the two take 3.3 GB of disk. On 4 cores the proof takes up to 40 minutes and 10 GB of
memory, and as long as it runs 27 GB more of disk. [Checking](https://rattlebell.com/docs/checking) says how bell
answers.

## Releasing a package

1. On a branch from a freshly fetched `origin/main`, set the version of the release in
   `packages/<name>/rattlebell.json` and run `node scripts/write-changelog.mjs <name>`. It writes the section of that
   version into `packages/<name>/CHANGELOG.md`, which it creates when missing (see "The title of a pull request" in
   CONTRIBUTING.md). A new package already holds the version `0.1.0` with its section, so its first release starts at
   step 3.
2. Merge the branch to `main` through a pull request titled `release(<name>): <version>`.
3. Wait for the run of CI on `main` for that merge to pass. Then tag the merge with `<name>-v<version>`, such as
   `sqlite_vfs-v0.1.0`, and push the tag.
4. `.github/workflows/publish.yml` takes the verdict of that run. For a tag on a commit whose run on `main` has not
   passed, or is still at work, it runs the whole check of CI itself, about an hour. Then, in the environment
   `release`, it checks the tag with `scripts/check-tag.sh`, which refuses a version without its section in the
   changelog, and runs `bell publish` in the package folder. No token is stored: bell publishes through the trusted
   publisher of the package.

A package publishes after the siblings it depends on, since a publish refuses a dependency with no published version in
its range: after each one its row in the table above builds on, whatever the order of the rows. Push one release tag at
a time and wait for its run to end: of the runs that wait behind a running publish, GitHub keeps only the newest and
cancels the others.

rattlebell.com then proves the version and everything below it from nothing. It stops a first attempt after 30 minutes
and the last one after 60. On 4 cores that proof takes 15 minutes for `sqlite`, 11 for `sqlite_planner`, and less for
each other package.

## What the owner sets up

- On rattlebell.com, once per package: a trusted publisher of the package that names the repository
  `rattlebell/sqlite`, the workflow `publish.yml`, and the environment `release`, or no environment. Until it stands, a
  release tag of the package fails at the publish.
- On GitHub, once for the repository: the environment `release`, guarded by a required reviewer. Without the reviewer a
  release tag publishes with nobody asked.

## License

Apache License 2.0, see [LICENSE](LICENSE). Each package carries its own copy. SQLite itself is in the public domain.
