# Contributing

Each package follows the rules below. They are the rules of [fundamentals](https://github.com/rattlebell/fundamentals),
the model of this repository, and exist so that every package can later take its proofs without a change of shape. Rules
1 and 5 differ from it for one package, and rule 7 is new here; each says why. `docs/GUIDE.md` of the Rattle repository
and the README of its Rust dialect (`tests/dialect/README.md`) explain the terms.

## The rules of a package

1. **A plain Rattle root, the code in dialect modules.** `src/lib.rt` is plain Rattle and holds only the crate doc,
   `mod` lines, and `pub use` lines; a module is public only under `#[doc(hidden)]`, as rule 7 describes. Every other
   module starts with `#![dialect(Rust)]`. A plain root keeps the crate confined, so it can do no IO; the dialect keeps
   overflow, index, and cast checked at run time, which leaves no proof goal. Every function is therefore partial, and
   the package README says so in one line.

   A database reads and writes files, so one file differs from `fundamentals`: `packages/sqlite_vfs/src/linux.rt`, the
   implementation of the file system trait over Linux, marks its functions `#[unconfined]`. Everything above the trait
   stays confined and takes its files, its clock, and its random bytes from there. Only `sqlite` says which
   implementation that is where a program names none, so the calls that open a connection over Linux are marked too, in
   `connection.rt`; `Connection::open_on`, which takes a file system, is not. `scripts/check.sh` refuses the word
   `unconfined` in the code of any other file, anything else in `src/lib.rt`, and a `root` key in a manifest, which
   would name another root.
2. **Lawful traits on every public type.** In the dialect, the names `PartialEq`, `Eq`, `PartialOrd`, `Ord`, and
   `Hash` stand for the loose traits, which meet no lawful bound. `std::lang::rust::native` holds the lawful traits of
   the same names: import them from there, so that a derive gives the lawful ones, and write no impl of them by hand,
   since a handwritten lawful impl owes a proof. No loose collection (the dialect's `HashMap`, `BTreeMap`, sets, heap)
   is part of a public type. A type derives fewer of them only where the compiler takes no lawful derive, such as for a
   type that holds an `f64` or a trait object, or where the derived impl would be wrong for the type; the package README
   names which and why. A type below `src/core/` that the root does not export is no part of the API (rule 7), so it
   derives what its callers use.

   Whoever adds an enum, or a struct of public fields alone, that `sqlite` exports decides whether a later version can
   add to it. An error, what a program names or is asked about, and what a program is given can grow: they carry
   `#[non_exhaustive]` where they are defined, in whichever package that is, and what a test of a program has to make of
   them gets a `new` or a `Default`. The others are closed: what a program fills in, since the attribute would forbid
   the literal; what the format of the file or the interface of SQLite fixes; and what a function, a module, or a file
   system has to answer, where the build shall ask for a new case. Each of them stands under its reason in `closedTypes`
   of `scripts/rules/package-rules.mjs`, and `scripts/check.sh` refuses a type that is neither marked nor there. A
   struct with a private field grows by itself, so it needs neither.
3. **No `unsafe`, no dependency outside `std` and sibling packages, and bad input is an `Err`** of an error type of
   the package, never a panic: an enum, or a struct where every fault has the same fields, with a kind once it has
   more than one fault. What comes out of a file is hostile input: its work, its nesting, and its memory are bounded.
   No error holds a path or the content of a database, since both can be personal. `scripts/check.sh` holds the first
   two, and refuses the key `unsafeDependencies`, under which bell takes a dependency too.

   An error that carries the message of SQLite differs: it holds text of the statement, of the schema, or of an argument
   exactly where that message does, since the message is what a program over SQLite shows and compares. Text of the
   statement and of the schema may stand in its `Display`. Text of an argument, such as the path that a function of JSON
   was given, stands in a field of its own, as in `CallError` of `sqlite_vm`, and `Display` and `Debug` leave it out. The
   README of its package says so, and whoever takes such an error treats it as it treats the source of that text, which
   can hold personal data.
4. **Tests live in the crate `tests/<name>/`**, outside the package folder, since a pack takes every allowed file below
   it, and in a crate for each package, since the verified build proves a crate as a whole, and its memory grows with the
   crate, by about 5 GB for each MB of source: the tests of all, about 5 MB, would take more in one crate than
   `.github/workflows/ci.yml` gives a proof. Its `src/lib.rt` alone names the Rust dialect: a submodule is in the dialect
   with it, unless it names another, as `lawful.rt` in `tests/support/` does. A `pub fn run()` checks known answers from
   the file format or the grammar of SQLite, and calls `holds_laws` of `lawful.rt` with each public type the package
   defines that derives every lawful trait and that no other checked type of the package holds, so the build refuses a
   type that is only loose: a lawful derive takes no field that is. A type that derives fewer of them under rule 2, or
   has only one value, takes the helper of each trait it derives instead; `holds_equality_laws` is that of `Eq` and
   `Hash` in one. `scripts/check.sh` refuses the Rust dialect in a submodule, and an example in the README of `sqlite`
   that stands in no file of `tests/sqlite/`, so that the build compiles what the README shows.

   What the tests of several packages share has one of two homes. The crate in `tests/support/`, `sqlite_test_support`,
   holds what belongs to no one package, such as a page number or a file system that fails. What builds on one package,
   such as a program of `sqlite_vm` or a connection of `sqlite_schema`, stands in a public module of the test crate of
   that package, which the tests of the packages above it take by path.
5. **No `proof` key in a manifest.** The key declares what a package proves, and no function states a contract yet.

   One package has a proof file all the same: `packages/sqlite_vfs/proofs/Lib.antt` holds one line, which names the
   default tactic. The calls of `std::os::linux` for a descriptor, for a lock, for random bytes, and for the monotonic
   clock state a `requires`: on the length of the buffer, on the numbers that may pass, or on both. Without a tactic the
   verified build leaves these goals open and refuses the package. `scripts/check.sh` refuses the key, and a proof file
   anywhere else.
6. **No `minimumReleaseAgeExclude` in any manifest.** bell reads it only in the root project of an install, so in a
   package it does nothing, and `scripts/check.sh` refuses it there. The README shows the line a project of a user adds.
7. **Decisions stand apart from IO.** In a package that works on files or on pages, `src/core/` holds what is decided,
   as functions over values, and the files beside it load, call them, and write. So a rule that loses data when it is
   wrong, such as whether a journal is hot, is tested with values alone. A file below `src/core/`, or `src/core.rt`,
   names no package but `rattlebell__sqlite_format`, and reaches a module of its crate only by a path that starts with
   `crate::core::`. It writes no `super`, also not in `pub(super)`, which becomes `pub(crate)`, so that there is one
   form to search for. `scripts/check.sh` holds these edges. `fundamentals` has no such rule, since none of its packages
   does IO.

   `sqlite_schema` does no IO, so it has no core: whoever has a database hands it the rows of the schema table.

   `sqlite_planner` does none either, so what stands apart there is the choice of a plan from the program that carries
   it out. Only `write` names what a program of `sqlite_vm` is made of: the other modules name nothing of that package
   but the values that `plannerVmNames` in `scripts/rules/package-rules.mjs` lists, and what `plannerModuleVmNames` there
   adds for one of them, such as the question to a virtual table for `access`. `access` asks a virtual table through
   `best_index` and `find_function` of its handle, so its module runs while a plan is chosen, which is the one call out
   of the choice.

   In `sqlite`, only `src/engine.rt` and the files below `src/engine/` name `Machine`, `Btree`, or `Pager`: they alone
   run statements and open files.

   In `sqlite`, `sqlite_planner`, `sqlite_fts5`, and `sqlite_rtree` each module names only the others that
   `packageModules` in that file lists for it, by paths from `crate::` alone, and a new module gets a row there. The
   rows of a package form no cycle.

   The tests of a package are a crate of their own, so a package whose decisions they test writes `#[doc(hidden)]` and
   `pub mod core;` in its root. That module is no part of the API: the README of the package does not list it, and a
   version may change it at will. So no other package names it, nor imports a sibling by a glob or under another name,
   behind which a search would miss it; `scripts/check.sh` holds that too.

   A module outside the core can be one that the tests drive by itself too, since it works over the types of a sibling,
   as `plan` and `storage` in `sqlite_fts5` do over those of `sqlite_vm`. The root shows it as it shows the core, and no
   other package names it either.

Every public item has a doc comment. A package that depends on a sibling takes it by path and by version, such as
`{ "path": "../sqlite_format", "version": "^0.1.0" }`, since a publish needs the version.

## The SQLite the port follows

The port follows one version of SQLite, which the README names. Its source is in the public domain, and the behaviour of
its code decides a question the documents leave open: read the file and the function, and name both where a reader of
the port would otherwise wonder. The TH3 tests of SQLite are proprietary; nothing here comes from them.

`scripts/check-against-sqlite.sh` holds the packages against the `sqlite3` of that version, and CI runs it beside the
verified build. A test in `tests/<name>/` works alone, so what only the other program can show is a case there: a group
of cases is a file in `scripts/interop/cases/`, which exports them under a name that ends in `Cases`, and which
`scripts/interop/main.mjs` finds there. The cases reach a package through the commands of `tests/src/interop.rt`, where
each package has a set of its own and no command decides anything. That `sqlite3` knows no samples of `sqlite_stat4`, so
the cases about them open a second one with `openSamplingSession`, which `scripts/sampling-sqlite.sh` compiles from the
same source and keeps in the cache.

Its last step, `scripts/run-public-tests.sh`, runs the public tests of SQLite through the package `sqlite`. The records
that fail stand in `scripts/public-tests/known-failures/`, in a file for each package. A run fails on a failure that is
not there and on an entry that passes, so whoever mends one takes its line away. A new entry goes into the list of the
package it belongs to, which `--renew` only guesses.

`scripts/public-tests/passed.txt` has how many records of each file pass. A run fails where a file passes fewer, which
is how a statement shows that was taken before and is unsupported now. It also fails where a file has no line, but for a
run with `--long`, and prints the lines that the list needs. A change that lets the package do more leaves the run green
and may leave the list as it is; `--renew` raises the numbers.

`--renew` writes both lists anew for the files of its run. `--sqlite3 <path>` holds the readers of the test files
against the real program, and then neither list counts.

The grammar of `sqlite_syntax` is not written by hand: `scripts/write-grammar.sh` makes `src/grammar.rt` and
`src/parser/rules.rt` of that package from the source of SQLite, and `scripts/check-against-sqlite.sh` refuses a file that
is not what it writes.

To move to a newer version, read its release notes and the changes of the files the packages name, then change the
version everywhere it stands, with the address and the hashes of the archives in `scripts/sqlite-archive.sh`:
`git grep` for the old one finds each place. Then run `scripts/write-grammar.sh`; the build names each new rule of the
grammar that has no code yet.

## The verified build

CI holds every package and the test program to `bell check`, the verified build of bell. "Checking it on your machine"
in the README says how to run it.

With the bell and the compiler this repository pins, the verified build fails at forms that `bell build` takes. It calls
the crate refused where Rattle names a place in it, undecided where Rattle names none, and uncheckable where the proofs
do not cover what the crate uses. The packages below that crate can stay undecided then, which says nothing about them.
Whoever raises one of the two pins probes these forms again:

- **A text of more than 65,536 bytes in one `const`.** The log says "no proof can be generated yet for so long a
  string". Split it into two, as `tests/sqlite_syntax/src/corpus.rt` does.
- **`downcast` on a `Box<dyn Any>`.** The library of Rattle holds that method unproved, so the crate is uncheckable, and
  the log names `alloc::object::unproved`. `downcast_ref` and `downcast_mut` are proved, so borrow the value through one
  of them.
- **A public field of a struct that recurs, read by another crate**, such as a node of a tree, where the struct has a
  private field beside it. The log names "a field of another crate's struct that has private ones". So the fields of
  such a struct are all public, or all private behind methods.
- **The address of a reference in a closure**, such as `std::ptr::eq`. The log says "this makes or follows a raw
  pointer". A function may ask for it, so a closure calls one, as those of `sqlite_planner` call `is_same_place`.
- **A closure of a generic function that asks an `Option` over a type which holds an associated type of the parameter**,
  such as `is_some()` of an `Option<LoopPlan<Q>>` with a field of the type `Q::LoopNotes`. The log names "a call at a
  type that isn't known to be live". The function itself may ask, as `LevelPlan::unmatched` of `sqlite_planner` does.

## The title of a pull request

The changelog of each package is written from the titles of the pull requests merged to `main` whose scope names the
package, so every title is a Conventional Commit with exactly one scope, which
`.github/workflows/pull-request-title.yml` checks: `<type>(<scope>): <summary>`, all in lower case but the summary,
with a `!` before the colon for a breaking change, such as `fix(sqlite_format): refuse a header of a short file`. A pull
request is merged with a merge commit, since the changelog reads the title from the merge commit
`Merge pull request #<n>`: one merged by squash or by rebase gives no entry.

- `scripts/release/pull-request-title.mjs` names the types, and `scripts/release/changelog.mjs` the types the changelog
  takes and the group of each.
- The summary holds none of the marks `summaryMarkupMarks` in `scripts/release/pull-request-title.mjs` lists, also not
  inside backticks, since the changelog shows it as Markdown.
- The scope is the name of the package, its folder under `packages/`, when a user of that package notices the change,
  wherever its code lies. Else it is the part the change works on, such as `ci`, `release`, or `tests`.
- A change that the users of several packages notice gets a pull request of its own per package, since a title has one
  scope. Changes that only make sense together come as one, with the scope `packages`. Its title gives no entry, so the
  pull request writes its lines into the changelog of each package by hand, each with its number.

## Adding a package

A package is the parts below. `scripts/check.sh` holds those its header names; the review of its pull request holds the
rest. Beside them, the verified build has to accept the package: see "The verified build" above.

- `packages/<name>/`, where `rattlebell__<name>` is a package name bell takes, which `scripts/check.sh` checks, with
  `rattlebell.json` (name `rattlebell__<name>`, version `0.1.0`, license `Apache-2.0`, the repository, keywords),
  `LICENSE` with the bytes of the root `LICENSE`, `README.md`, `src/lib.rt`, and `CHANGELOG.md` with the section
  `0.1.0`. Its one line, `- add the package rattlebell__<name> (#<number>)`, names the pull request that adds the
  package, so it is written by hand once the number is known: `scripts/write-changelog.mjs` reads merged pull requests
  alone.
- `tests/<name>/`, the crate of its tests, with `src/lib.rt` and with `rattlebell.json` as its siblings write it: name
  `<name>_tests`, `"private": true`, and the dependency `"rattlebell__<name>": { "path": "../../packages/<name>" }`.
  Where its tests take a helper from those of a package below it, it also has the dependency
  `"<other>_tests": { "path": "../<other>" }`, as rule 4 says.
- In `tests/rattlebell.json`, the dependency `"<name>_tests": { "path": "./<name>" }`, then `bell install` in `tests/`
  to renew the lock.
- In `tests/src/main.rt`, in `main`, the call `<name>_tests::run();` on a line of its own.
- In the README, the row of the package in the table of "The parts of the port", with its state and with the packages
  its manifest depends on, which `scripts/check.sh` compares.
