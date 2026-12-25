# @rattlebell/sqlite_planner

The [query planner](https://sqlite.org/queryplanner.html) of SQLite 3 for Rattle. It takes a statement in which every
name is bound, as `prepare` of `sqlite_schema` gives it, chooses how it is carried out, and writes the program that
`sqlite_vm` runs. It does no IO: a plan is a value, and so is a program. A statement that SQLite refuses is an `Err`
with the message of SQLite, never a panic.

**An error can hold names and text of the statement and of the schema**, exactly where the message of SQLite does, and
so can the lines of a plan. Treat them as you treat the statement and the schema, which can hold personal data.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet.

This version plans a query over up to 64 stored tables, with every kind of join but RIGHT and FULL JOIN, by rowids, by
indexes, and by the key of a table WITHOUT ROWID, as SQLite chooses, and what needs no table. More tables are the error
`TooManyTables`. It plans INSERT, UPDATE, and DELETE over a stored table, with every index, constraint, and conflict
clause, with its triggers, and with foreign keys and their actions where the connection enforces them. It plans every
CREATE, DROP, and ALTER TABLE, REINDEX, VACUUM, and EXPLAIN of all these, and the checks of PRAGMA integrity_check,
quick_check, and foreign_key_check. Everything else is an `Err` of the kind
`Unsupported`, which names what is missing: of a change, ON CONFLICT, RETURNING, UPDATE with FROM, and a view or a
virtual table as its target, and one whole statement, ANALYZE.

## Example

```rust
use rattlebell__sqlite_planner::{plan, CompiledStatement, PlanEnvironment, PlannerSettings, Statistics};
use rattlebell__sqlite_schema::prepare;

// `catalog` and `environment` are those of `sqlite_schema`, over a database with the table t(a INTEGER PRIMARY KEY, b).
let prepared = prepare(b"SELECT b FROM t WHERE a = ?", &catalog, &environment)?;
let statement = prepared.statement.unwrap();
let (statistics, settings) = (Statistics::default(), PlannerSettings::default());
let chosen = plan(&statement, &PlanEnvironment { catalog: &catalog, statistics: &statistics, settings })?;

let lines: Vec<String> = chosen.describe()?.iter().map(|line| line.detail.to_string()).collect();
assert_eq!(lines, ["SEARCH t USING INTEGER PRIMARY KEY (rowid=?)"]);

let CompiledStatement::Program(program) = chosen.compile()? else { panic!("a query has a program") };
assert_eq!(program.parameter_count(), 1);
```

## API

- `plan(&statement, &environment)` chooses how a `PreparedStatement` is carried out and gives a `StatementPlan`. It
  reads no database.
- `StatementPlan::describe()` says the plan in the words of EXPLAIN QUERY PLAN, a `PlanLine { id, parent, detail }` for
  each row.
- `StatementPlan::compile()` gives a `CompiledStatement`: a `Program` for the machine, or a `ConnectionTask`.
- `CompiledStatement::programs()` gives that program, or those of the task in the order they run.
- `StatementPlan::fixed_columns()` gives the names of the columns of an EXPLAIN and of `PRAGMA page_size`, which stand
  in no bound statement, or `None` for any other statement.
- `plan_integrity_check(&check, &catalog, &environment)` gives the `Program` that holds one database against its schema,
  its pages, the rows of its tables, and the entries of their indexes. It gives each message as a row, and one row `ok`
  where there is none. `IntegrityCheck { tables, is_quick, most_messages }` says what it checks: every table of a
  database or one by its name, as `CheckedTables` of `sqlite_schema` has it, whether it leaves out the look for each
  entry, as `PRAGMA quick_check` does, and how many messages end it.
- `plan_foreign_key_check(&tables, &catalog, &environment)` gives the `Program` of `PRAGMA foreign_key_check`: a row
  with the table, the rowid, the parent, and the number of the key for each row that has no parent. The rowid is NULL in
  a table WITHOUT ROWID. A parent that does not fit its key is an error.
- `PlanEnvironment { catalog, statistics, settings }` is what a plan rests on beside the statement: the schemas it was
  prepared with, what ANALYZE found out about their rows, and the settings of the connection that only a plan reads. The
  other settings come with the statement.
- `Statistics` holds what ANALYZE found out, for each database. `DatabaseStatistics::queries(&schema)` gives the
  statements that read it, and `DatabaseStatistics::from_rows(&schema, &rows)` takes the rows of each of them, in the
  same order. `Statistics::replace` puts that in the place of what was known of the database, and `Statistics::detach`
  forgets it.
- `PlannerSettings { reverses_unordered_rows }` is what `PRAGMA reverse_unordered_selects` sets.
- `PlanError { kind, offset }`: its `Display` is the message of SQLite, and `offset` the byte that
  `sqlite3_error_offset` gives.

Every public type has the lawful `Eq`, `Ord`, and `Hash`, but for these: `StatementPlan`, `CompiledStatement`,
`ConnectionTask`, and `VacuumTask` hold functions and collations, and `PlanEnvironment` holds the catalog.

## What a connection does itself

A program changes databases. What changes the connection is a `ConnectionTask`:

- `Attach { values }`: run the program, whose one row holds the name of the file, the name of the schema, and the key,
  which is NULL without one. Then open the database, read its schema, and put it into the `Catalog` with `attach`.
- `Detach { values }`: run the program, whose one row holds the name of the schema, then close that database and take it
  out of the `Catalog` with `detach`.
- `Pragma { database, name, value }`: read or set what the PRAGMA names. The value is one text, without quotes and with
  its minus. `read_schema_pragma` of `sqlite_schema` answers those that only read the schema. `page_size` without a
  value is a program, since virtual tables ask for it within a statement, where no connection carries out a task.
- `Vacuum(VacuumTask { database, file, new_database, begin, copy })`: write the database anew, as below.

A VACUUM goes these steps, in the order of `sqlite3RunVacuum`, whose messages it gives:

1. Run `file`, if there is one: its one row holds the value behind INTO.
2. Refuse within a transaction, with `cannot VACUUM from within a transaction`, and while another statement of the
   connection runs, with `cannot VACUUM - SQL statements in progress`. Refuse a value behind INTO that is no text, with
   `non-text filename`. SQLite attaches the new database, so with as many attached ones as the connection may have,
   refuse with `too many attached databases - max 10`, also without INTO.
3. Open the new database: the file behind INTO, else a temporary one that nobody else sees. Refuse a file that does not
   open, with `unable to open database: ` and its name, and then one that has bytes, with `output file already exists`.
   The new database has the page size, the reserved bytes, the auto-vacuum mode, and the encoding of the old one, or
   what a PRAGMA asked for since. The page size of a database in memory stays, with INTO and without, and that of one in
   WAL mode stays without INTO. A database without a table has no encoding that binds it, so its copy takes the one of
   the connection, which has to be decided here: the header of a new database always names one, where SQLite leaves the
   field 0 that no table has set yet. Give the new database to the machine under the id `new_database`, by
   `Machine::attach_copy`.
4. Run `begin`. It begins the transaction and locks the old database for this connection alone, or only reads it with
   INTO. Where the schema moved, it answers `SchemaChanged` before it did anything: then close the new database, and go
   back to the first step with a new plan. Else run `copy`.
5. Without INTO, put the pages of the new database in the place of the old ones, before the transaction ends and its
   lock with it: a file that is exchanged behind the transaction leaves a gap for another program. That is
   `sqlite3BtreeCopyFile`, here `Machine::replace_with_copy`, which rolls the transaction back where it fails. The
   commit counts the change counter up.
6. Commit, or roll back after a failure. Then close the new database and read every schema anew, also after a failure.

`PRAGMA integrity_check` and `quick_check` take a number, the most messages, or the name of a table:

1. A value that begins with a number is that number, without its sign, so `-3` is 3. It is 100 without one, and for 0. A
   name goes over the one table that has it, in whichever database the name is found first.
2. Without the name of a database, run a program for each database, in the order of their ids. All of them share one
   number of messages: a row counts for one, but the first row of a program that begins with `*** in database` counts
   for each line behind that one. Plan the next program with what is left, and stop where nothing is.
3. Stop too behind a row `database disk image is malformed`, which ends the whole check.
4. Drop the row `ok` of each program, and give one where no program had a message.

`PRAGMA foreign_key_check` takes the name of a table. Without one it goes over the main database, or over the one that
stands before its name.

BEGIN, COMMIT, and the statements of a savepoint are programs, and so are those that change the schema.

A program rests on the schemas it was planned with, and the `Catalog` is a copy of what the databases hold. So behind
each program, also one that failed, read the schema of each database anew that `Machine::take_changed_schemas` names,
and put it into the catalog with `replace`. The README of [`rattlebell__sqlite_vm`](../sqlite_vm/README.md) says which
these are. What was planned before that is void, so plan it again. Where a program answers `SchemaChanged`, it did
nothing yet: then prepare and plan the statement again, as `sqlite3_step` does.

SQLite turns `SchemaSettings::creates_legacy_format` off whenever it reads the whole schema of the main database and
finds the format 4, since a VACUUM under it gives the copy the format 1, in which no index descends. So turn it off with
the first read, and with each one behind an ALTER TABLE of a table of the main database, a VACUUM, a ROLLBACK, a
ROLLBACK TO, a failure that ended the transaction, and a change of another connection. Leave it as it is with the read
behind an own CREATE or DROP, for which SQLite reads the new rows alone.

A program that changes the schema writes no encoding, where the first CREATE of SQLite writes that of the connection
beside the schema format. A program runs in one encoding, and every database has it from the start. So give a database
without a schema its encoding before you plan the statement: open a file without a page as a new database in it, and
write it into the header of a file that has one without an encoding, such as behind `PRAGMA user_version`.

The handle of a virtual table has to be connected before a program over the table is compiled, DROP TABLE and ALTER
TABLE among them, else it is `Build`. Only CREATE VIRTUAL TABLE takes a new one and connects it. DROP TABLE and RENAME
TO end the handle, and so does a rollback behind the CREATE, so the table then needs another one under its name.

Every statement behind an EXPLAIN is a program too, also one that is a task without it. The program gives constant rows:
it does nothing of the statement, uses no database, and takes the parameters of the statement. Behind the EXPLAIN of an
INSERT, UPDATE, or DELETE, or of a DROP TABLE that deletes the rows first, `changes()` answers 0, as in SQLite. A fault
of the statement is that of its EXPLAIN.
`fixed_columns` gives the names of the columns:

- `EXPLAIN QUERY PLAN` gives a row for each line of `describe`: `id`, `parent`, `notused`, which is always 0, and
  `detail`. A task has none.
- `EXPLAIN` gives a row for each line of `Program::explain`. `addr` is the address within the routine, `opcode` the name
  of the instruction, `p4` its operands, or NULL without any, and `comment` the name of the routine. `p1`, `p2`, `p3`,
  and `p5` are NULL. ATTACH and DETACH show the program of their values, VACUUM shows its programs in the order they
  run, and a PRAGMA that is a task gives no row.

A connection reads the statistics with each schema it reads, and again behind ANALYZE, as SQLite does. Without them, or
with those of an older schema, `plan` goes by the guesses of SQLite. A plan is right with any.

A program that breaks a constraint gives the error that the clause in force asks for, with the message of SQLite. What
ABORT, FAIL, and ROLLBACK then leave of the statement and of the transaction is the work of the machine, and so are
`changes()`, `total_changes()`, and `last_insert_rowid()`.

## How it is built

1. `plan` turns the bound statement into a plan. Every choice that could change the order of rows or a line of EXPLAIN
   QUERY PLAN falls here, so a test reads it without running anything.
2. `compile` writes the program of the plan. It decides alone how one expression is computed, such as whether a
   constant is computed once or a list of IN is searched through an index, which shows in neither. The lines of
   `describe` are noted where the instructions they speak of are written, so they cannot drift from the program.

An expression of a plan is the `BoundExpression` of `sqlite_schema`, with the plan of a query in the place of each bound
one. So a query that nobody planned cannot get into a program.

## Limits

Hostile input is an error, never a panic. The bounds of `sqlite_schema` hold for the statement. Beside them, expressions
nest at most 5,000 levels here, by the measure of `BoundExpression::levels`, else `TreeTooDeep`, so that `compile` and
`describe`, which go down the tree, overflow no stack of 8 MB. The deepest statement needs most of it. A thread that
`std` starts has 2 MB unless told otherwise, and an overflow of the stack ends the process, so call both on a thread
with 8 MB. SQLite takes 1,000 operations inside of each other, which are 3,000 levels at most. Generated columns that
name each other are written anew wherever they are named, and a DEFAULT for each INSERT that leaves its column out and
each foreign key that sets it, with 1,000,000 expressions a statement at most, else `TooLarge`; SQLite has no such
bound. Under REPLACE every unique index writes how a row leaves the table: its entries in all the other indexes, the
search for each parent and for the children of each key, and the call of each trigger. So the program grows with the
square of the number of indexes, and with the product of it and the number of keys and triggers. The changes of a
statement and of all the triggers and actions that it sets off have 5,000,000 such parts at most, else
`TooManyChangeParts`, which comes before any of them is written. The indexes that a statement fills count too, and so do
the tables that a VACUUM copies. A part is a column of a row, a term of an entry, or an old column that a trigger reads,
and a search or a scan has some for each column of the key, of the table, and of the index it reads. SQLite ends at
250,000,000 instructions. What a statement repeats of the texts and BLOBs of the schema, such as a long DEFAULT for each
index, each step of a trigger, and each foreign key that sets it, or a long name in each message and in the line of the
plan for each table that is joined, has 250,000,000 bytes at most, all together, else `TooManyRepeatedBytes`. The same
bound holds for the lines of an EXPLAIN, whose instructions each name the whole key that they work with.

A check reads a file that can be damaged anywhere. It ends for any, since a walk of `sqlite_btree` does, and gives at
most as many messages as it may. What cannot be read is a message or an error of the program. In a tree that names one
page many times, which is damage, a walk can take very long, as in SQLite.

## What differs from SQLite

- **This version** searches by no index for OR, LIKE, or GLOB, takes no skip scan, builds no automatic index and no
  Bloom filter, and turns no EXISTS into a join. SQLite can choose other loops by each of these, so rows without
  ORDER BY can come in another order there, and with LIMIT other rows. An UPDATE in a trigger for which SQLite searches
  by several indexes for OR reads its table there first, so a later INSERT from a query into the same table, in the same
  trigger, gathers its rows, where this version does not. It shows where that query ends the trigger by
  `RAISE(IGNORE)`. The samples of `sqlite_stat4`, which a SQLite built with `SQLITE_ENABLE_STAT4` writes and goes by,
  are not read.
- **A virtual column of the type ANY.** SQLite ends some queries over an index with such a column of a STRICT table by
  `internal query planner error`. This package answers them.
- **A key that is taken again.** Where REPLACE makes an UPDATE of a table WITHOUT ROWID remove a row, and what that sets
  off puts another row under the same key, the statement fails with `UNIQUE constraint failed`, as every such change
  does. For a primary key of several columns SQLite 3.55.0 misses that row: it writes over it and leaves its entries in
  the other indexes, which `PRAGMA integrity_check` reports.
- **The terms of WHERE.** Where WHERE compares a column by equality with a constant, SQLite puts the constant in the
  place of the column in its other terms. So another way to the rows can be chosen, another error can come first, a
  function can be called more or less often, and one side can fail where the other gives an answer, as with
  `rowid = 1 AND json_extract(+oid, 'bad')`. Below an OR, SQLite also knows that `c IS NULL` never holds for a column
  that is NOT NULL, and passes over what stands beside it, as long as an index could serve the sides before it. Here a
  LIKE or a GLOB with a fixed beginning is no such side, nor is an OR of comparisons that SQLite makes one IN or one
  comparison of. So `d LIKE 'y%' OR (json(d) AND c IS NULL)` can fail here alone.
- **A column on the right alone.** SQLite reads `5 = a` as `a = 5` everywhere. Here it does so to find rows, but not
  below an OR, nor where it looks for the condition in the expressions and in the filter of an index. So an index with
  `WHERE a = 5 OR b = 1` does not serve `5 = a OR b = 1`, and with INDEXED BY that is `no query solution`.
- **ALTER TABLE** finds what is wrong with a new text of the schema, such as an index over the column that goes, before
  it runs, as `sqlite_schema` says. SQLite finds it while it runs. Where ADD COLUMN computes a CHECK or a generated
  column for the rows that are there, and that fails, the statement ends with the message of the failure, such as
  `integer overflow`. SQLite loses it and says `SQL logic error`.
- **ADD COLUMN with a CHECK or a generated column** judges the rows by the new column and by each CHECK. SQLite also
  computes the VIRTUAL columns with a type that the table had before, so it says `SQL logic error` where one of them
  fails for a row. Here such a column fails once it is read. In a STRICT table, a generated column whose value has
  another type ends the statement with `cannot store TEXT value in INT column t.b`, where SQLite says
  `constraint failed`.
- **VACUUM of a database of the old schema format**, in which every index ascends, puts the rows of a table in anew
  where one of its indexes descends by its text. With a generated column in the table SQLite fails there, such as
  with `table vacuum_db92099c92c285b0.t has 1 columns but 2 values were supplied`. Here it works.
- **The checks over a damaged page** give the messages of SQLite in its order until they come to a cell or a header
  that `sqlite_btree` refuses, such as a cell that begins outside its page or runs past its end. There the program ends
  with `database disk image is malformed`, as an error, and SQLite goes on with the bytes that it finds. So it does with
  a record that has no header, which SQLite takes for one without columns, and for which this package gives that text as
  its last row. A CHECK with `IS NULL` or `typeof` reads the whole value here, so a damaged overflow chain ends it, and
  SQLite looks at the type alone. Where the file ends within a page, the rest of that page is 0 here, and SQLite can
  fail with `disk I/O error`.
- **A check of a table without a tree**, whose row in the schema names no page, is refused before it runs.
- **The numbers of the lines** count from 1. SQLite takes the address of an instruction for each. What belongs to what
  is the same. `notused` is 0, where SQLite shows the cost that it estimates for a loop.
- **`PRAGMA page_size`** reads the database in a transaction, so it says what is true now, also where another connection
  made the database meanwhile. SQLite answers what it last knew and touches no file. So beside an exclusive lock of
  another connection it fails here with `database is locked`, it keeps a shared lock on the database behind a BEGIN, and
  it counts as a reader while it stands on its row.
- **EXPLAIN of a PRAGMA** does nothing. SQLite sets some of them already as it prepares them, so
  `EXPLAIN PRAGMA foreign_keys = ON` sets it there.
- **A half-read EXPLAIN** stands in nobody's way, since it uses no database. In SQLite one of a statement that would use
  a database counts as a reader, so a DROP TABLE beside it is refused with `database table is locked`.
- **The opcodes** are those of `sqlite_vm`, and so are their operands, their number, their order, and their addresses,
  which begin anew with each routine. Within one expression, how often a function is called and which error comes first
  follow SQLite. Over the rows of a query both also depend on the way to them and on the terms of WHERE.
- **`OP_SeekScan` and `OP_DeferredSeek`** have no counterpart. They save time in some searches and show neither in a
  plan nor in an answer.

## License

Apache License 2.0, see [LICENSE](LICENSE).
