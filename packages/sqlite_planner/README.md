# @rattlebell/sqlite_planner

The [query planner](https://sqlite.org/queryplanner.html) of SQLite 3 for Rattle. It takes a statement in which every
name is bound, as `prepare` of `sqlite_schema` gives it, chooses how it is carried out, and writes the program that
`sqlite_vm` runs. A plan is a value, and so is a program. It opens no file and no database: what reads a schema, or
compiles the SQL that runs within a statement, runs its programs on the machine or the statement that you hand it. A
statement that SQLite refuses is an `Err` with the message of SQLite, never a panic.

**An error can hold names and text of the statement and of the schema**, exactly where the message of SQLite does, and
so can the lines of a plan. Treat them as you treat the statement and the schema, which can hold personal data.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet.

This version plans a query over one table by its rowid or by a scan, and what needs no table. It plans INSERT, UPDATE,
and DELETE over a stored table, with every index, constraint, and conflict clause, with its triggers, and with foreign
keys and their actions where the connection enforces them. It plans every CREATE, DROP, and ALTER TABLE, REINDEX,
VACUUM, and EXPLAIN of all these. Everything else is an `Err` of the kind `Unsupported`, which names what is missing: of
a change, ON CONFLICT, RETURNING, UPDATE with FROM, and a view or a virtual table as its target, and one whole
statement, ANALYZE.

## Example

```rust
use rattlebell__sqlite_planner::{plan, CompiledStatement, PlanEnvironment};
use rattlebell__sqlite_schema::prepare;

// `catalog` and `environment` are those of `sqlite_schema`, over a database with the table t(a INTEGER PRIMARY KEY, b).
let prepared = prepare(b"SELECT b FROM t WHERE a = ?", &catalog, &environment)?;
let statement = prepared.statement.unwrap();
let chosen = plan(&statement, &PlanEnvironment { catalog: &catalog })?;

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
- `PlanEnvironment { catalog }` is what a plan rests on beside the statement: the schemas it was prepared with. The
  settings of the connection come with the statement.
- `read_schema(opened, encoding, &environment, run)` reads the `DatabaseSchema` of a database by a program, in the
  transaction that is open or else in one of its own. `run` gets the program and a function that takes each of its rows,
  and ends with the first `Err` of either.
- `is_catalog_outdated(&catalog, run)` says whether a database has another schema cookie by now than its schema in the
  catalog.
- `NestedSqlCompiler` is the `SqlCompiler` of a connection, for `Machine::set_sql_compiler`: it compiles the SQL that
  virtual tables run within a statement. `begin_statement(&catalog, &environment)` tells it by what.
- `PlanError { kind, offset }`: its `Display` is the message of SQLite, and `offset` the byte that
  `sqlite3_error_offset` gives.

Every public type has the lawful `Eq`, `Ord`, and `Hash`, but for these: `StatementPlan`, `CompiledStatement`,
`ConnectionTask`, `VacuumTask`, and `NestedSqlCompiler` hold functions and collations, and `PlanEnvironment` holds the
catalog.

## What a connection does itself

A program changes databases. What changes the connection is a `ConnectionTask`:

- `Attach { values }`: run the program, whose one row holds the name of the file, the name of the schema, and the key,
  which is NULL without one. Then open the database, read its schema, and put it into the `Catalog` with `attach`.
- `Detach { values }`: run the program, whose one row holds the name of the schema, then close that database and take it
  out of the `Catalog` with `detach`.
- `Pragma { database, name, value }`: read or set what the PRAGMA names. `read_schema_pragma` of `sqlite_schema` answers
  those that only read the schema. `page_size` without a value is a program, since virtual tables ask for it within a
  statement, where no task can run.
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
5. Without INTO, put the pages of the new database in the place of the old ones and count the change counter up, before
   the transaction ends and its lock with it. That is `sqlite3BtreeCopyFile`, which no package below offers yet. A
   connection without it can carry out VACUUM INTO alone: a file that is exchanged behind the transaction leaves a gap
   for another program.
6. Commit, or roll back after a failure. Then close the new database and read every schema anew, also after a failure.

BEGIN, COMMIT, and the statements of a savepoint are programs, and so are those that change the schema.

A program rests on the schemas it was planned with, and the `Catalog` is a copy of what the databases hold. So read the
schema of every database anew by `read_schema`, and put it into the catalog with `replace`:

- behind each program of a CREATE, a DROP, or an ALTER TABLE that came to its end. It writes the next cookie, but one
  statement can change the temporary schema too, as ALTER TABLE does for a view there;
- behind a ROLLBACK or a ROLLBACK TO, and behind a failure that ended the transaction, if such a program ran in that
  transaction, or if a schema was read in it, since the SQL within a statement can have changed that. The cookie does
  not show it: the next change writes the number that the lost one had;
- where a statement fails to prepare and `is_catalog_outdated` says so. Then prepare it once more;
- where a program answers `SchemaChanged` before it did anything, since another connection changed the schema. Then
  prepare and plan the statement again, as `sqlite3_step` does.

What was planned before that is void, so plan it again too. REINDEX changes no schema.

SQLite turns `SchemaSettings::creates_legacy_format` off whenever it reads the whole schema of the main database and
finds the format 4, since a VACUUM under it gives the copy the format 1, in which no index descends. So turn it off with
the first read, and with each one behind an ALTER TABLE of a table of the main database, a VACUUM, a ROLLBACK or a
ROLLBACK TO that took back a change of a schema, and a change of another connection. Leave it as it is with the read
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

A program that breaks a constraint gives the error that the clause in force asks for, with the message of SQLite. What
ABORT, FAIL, and ROLLBACK then leave of the statement and of the transaction is the work of the machine, and so are
`changes()`, `total_changes()`, and `last_insert_rowid()`.

## SQL within a statement

A virtual table can run SQL while a statement calls it. Hold one `NestedSqlCompiler` in an `Arc`, give it to the machine
by `set_sql_compiler`, and call `begin_statement` before each statement with the catalog and the environment that it was
prepared with. That costs nothing while both stay the same.

- **It keeps the program of each text**, 1,000 at most, past which all of them go. Another schema, function, collation,
  setting, or authorizer has every text compiled anew, and so has a change of a schema that the SQL within a statement
  makes, that another connection makes, or that is undone. It then reads the schemas itself, within the statement.
- **It goes by the settings of the module**, `TextSettings`, and by `is_within_statement`: in defensive mode the SQL can
  write the shadow tables of a module, but not the schema table.
- **What a connection does itself is an `Err`**, such as `cannot run VACUUM within another statement`, since no program
  carries it out: ATTACH, DETACH, VACUUM, and every PRAGMA but `page_size` without a value. BEGIN, COMMIT, and the
  statements of a savepoint are refused by the machine.
- **ALTER TABLE … RENAME TO of a virtual table** runs in SQLite with `SchemaSettings::alters_tables_as_before` on while
  the module renames its own tables. So hand over an environment with that setting on before such a statement.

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
search for each parent, the scan for the children of each key, and the call of each trigger. So the program grows with
the square of the number of indexes, and with the product of it and the number of keys and triggers. The changes of a
statement and of all the triggers and actions that it sets off have 5,000,000 such parts at most, else
`TooManyChangeParts`, which comes before any of them is written. The indexes that a statement fills count too, and
so do the tables that a VACUUM copies. A part is a column of a row, a term of an entry, or an old column that a trigger
reads, and a search or a scan has some for each column of the key and of the table it reads. SQLite ends at 250,000,000
instructions. What a statement repeats of the texts and BLOBs of the schema, such as a long DEFAULT for each index, each
step of a trigger, and each foreign key that sets it, or a long name in each message, has 250,000,000 bytes at most, all
together, else `TooManyRepeatedBytes`. The same bound holds for the lines of an EXPLAIN, whose instructions each name
the whole key that they work with.

## What differs from SQLite

- **This version** uses no index, neither for a search nor as a covering one, nor the key of a table WITHOUT ROWID. It
  scans a table for a range of its rowid and for IN and OR over it, such as `rowid IN (3, 1)`. SQLite searches by all of
  these. So rows without ORDER BY can come in another order, and with LIMIT other rows come: `SELECT b FROM ix LIMIT 1`
  over `ix(a, b UNIQUE, c)` reads the index in SQLite and the table here. It also sorts where the rowid or an equality
  in WHERE gives the order already. The rows that point to a changed row by a foreign key are found in the same way: by
  their rowid where that holds the key and compares as an integer, else by a scan. An UPDATE or a DELETE in a trigger
  that SQLite finds its one row for by a unique index changes it there at once, where this version can gather the rows
  first. A later INSERT from a query into the same table, in the same trigger, then gathers its rows too, which shows
  where that query ends the trigger by `RAISE(IGNORE)`.
- **A key that is taken again.** Where REPLACE makes an UPDATE of a table WITHOUT ROWID remove a row, and what that sets
  off puts another row under the same key, the statement fails with `UNIQUE constraint failed`, as every such change
  does. For a primary key of several columns SQLite 3.55.0 misses that row: it writes over it and leaves its entries in
  the other indexes, which `PRAGMA integrity_check` reports.
- **The terms of WHERE.** Where WHERE compares a column by equality with a constant, SQLite puts the constant in the
  place of the column in its other terms, and it asks for the terms of a row equality behind all others. So another
  error can come first, a function can be called more or less often, and one side can fail where the other gives an
  answer, as with `rowid = 1 AND json_extract(+oid, 'bad')`. Below an OR, SQLite also knows that `c IS NULL` never holds
  for a column that is NOT NULL, and passes over what stands beside it, as long as an index could serve the sides before
  it. Here a LIKE or a GLOB with a fixed beginning is no such side, nor is an OR of comparisons that SQLite makes one IN
  or one comparison of. So `d LIKE 'y%' OR (json(d) AND c IS NULL)` can fail here alone. To look a value of such a side
  up among the expressions of the indexes, a statement compares 1,000,000 expressions at most, and past that it finds
  none.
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
- **The numbers of the lines** count from 1. SQLite takes the address of an instruction for each. What belongs to what
  is the same. `notused` is 0, where SQLite shows the cost that it estimates for a loop.
- **SQL within a statement** can run no PRAGMA but `page_size`, no ATTACH or DETACH, and no transaction. SQLite takes
  most of these there. A schema that turns out damaged while it is read there can end the statement around it too, since
  the program that reads it has given a row by then.
- **EXPLAIN of a PRAGMA** does nothing. SQLite sets some of them already as it prepares them, so
  `EXPLAIN PRAGMA foreign_keys = ON` sets it there.
- **A half-read EXPLAIN** stands in nobody's way, since it uses no database. In SQLite one of a statement that would use
  a database counts as a reader, so a DROP TABLE beside it is refused with `database table is locked`.
- **The opcodes** are those of `sqlite_vm`, and so are their operands, their number, their order, and their addresses,
  which begin anew with each routine. Within one expression, how often a function is called and which error comes first
  follow SQLite. Over the rows of a query both also depend on the first and the third point here.
- **`OP_SeekScan` and `OP_DeferredSeek`** have no counterpart. They save time in some searches and show neither in a
  plan nor in an answer.

## License

Apache License 2.0, see [LICENSE](LICENSE).
