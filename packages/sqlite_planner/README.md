# @rattlebell/sqlite_planner

The [query planner](https://sqlite.org/queryplanner.html) of SQLite 3 for Rattle. It takes a statement in which every
name is bound, as `prepare` of `sqlite_schema` gives it, chooses how it is carried out, and writes the program that
`sqlite_vm` runs. It does no IO: a plan is a value, and so is a program. A statement that SQLite refuses is an `Err`
with the message of SQLite, never a panic.

**An error can hold names and text of the statement and of the schema**, exactly where the message of SQLite does, and
so can the lines of a plan. Treat them as you treat the statement and the schema, which can hold personal data. The text
of a module that fails can hold what its arguments do. `PlanError::message` alone gives that, so do not log it.

Its functions are partial, so a `#[total]` caller cannot call them yet. What is proven of a part inside of it stands
under "What is proven".

This version plans a query over up to 64 tables, with every kind of join, as SQLite chooses, and what needs no table. A
stored table is read by rowids, by indexes, and by the key of a table WITHOUT ROWID, and a
[virtual one](https://sqlite.org/vtab.html), or a table-valued function such as `json_each`, by the plans that its
module offers. More tables are the error `TooManyTables`. Where SQLite does, a join fills an
[automatic index](https://sqlite.org/optoverview.html#autoindex) over a table that has no useful one, and a Bloom filter
that spares it searches for keys that a table lacks. A query can gather its rows by aggregates, GROUP BY, HAVING, and
DISTINCT. Its expressions can hold further queries: for a value or a row of values, in EXISTS, and behind IN, inside of
each other and with columns and aggregates of the queries around them. Behind FROM it takes queries, views, and common
tables, whose rows come one at a time where SQLite does so, and else stand in a table for every read of them. UNION ALL,
UNION, EXCEPT, and INTERSECT run one query behind the other or merge them in one order. A query can have
[functions over windows](https://sqlite.org/windowfunctions.html) in its results and its ORDER BY, also beside
aggregates and GROUP BY: those of SQLite and each aggregate that can take a row out again, over every frame. A common
table can
[read itself](https://sqlite.org/lang_with.html#recursive_common_table_expressions), at each place where another one can
stand. Its rows wait in a queue, in the order they came or in that of its ORDER BY, with UNION each row once. It plans
INSERT, UPDATE, and DELETE over a stored table, with every index, constraint, and conflict clause, with ON CONFLICT and
RETURNING, with its triggers, and with foreign keys and their actions where the connection enforces them. It plans the
same three over a virtual table, and over a view with INSTEAD OF triggers. The expressions of a change can hold queries,
also those of ON CONFLICT and RETURNING, an INSERT takes the rows of any query, and an UPDATE can have behind its FROM
what a query can. All this works in the condition and the steps of a trigger too. It plans every CREATE, DROP, and ALTER
TABLE, REINDEX, ANALYZE, VACUUM, and EXPLAIN of all these, and the checks of PRAGMA integrity_check, quick_check, and
foreign_key_check. CREATE TABLE AS takes any query too, and so do the values of ATTACH, DETACH, and VACUUM INTO. Where a
database has samples in `sqlite_stat4`, a plan goes by them as a SQLite built with `SQLITE_ENABLE_STAT4` does. ANALYZE
writes `sqlite_stat1` alone, as a build without it does.

## Example

```rust
use rattlebell__sqlite_planner::{plan, CompiledStatement, PlanEnvironment, PlannerSettings, Statistics};
use rattlebell__sqlite_schema::prepare;

// `catalog` and `environment` are those of `sqlite_schema`, over a database with the table t(a INTEGER PRIMARY KEY, b).
let prepared = prepare(b"SELECT b FROM t WHERE a = ?", &catalog, &environment)?;
let statement = prepared.statement.unwrap();
let (statistics, settings) = (Statistics::default(), PlannerSettings::default());
let rests_on = PlanEnvironment { catalog: &catalog, statistics: &statistics, settings, parameters: &[] };
let chosen = plan(&statement, &rests_on)?;

let lines: Vec<String> = chosen.describe()?.iter().map(|line| line.detail.to_string()).collect();
assert_eq!(lines, ["SEARCH t USING INTEGER PRIMARY KEY (rowid=?)"]);

let CompiledStatement::Program(program) = chosen.compile()? else { panic!("a query has a program") };
assert_eq!(program.parameter_count(), 1);
```

## API

- `plan(&statement, &environment)` chooses how a `PreparedStatement` is carried out and gives a `StatementPlan`. It
  reads no database. It asks the module of each virtual table whose rows the statement looks for, for its plans, through
  `best_index` of the handle, and a failure there ends the statement with the text of the module.
- `StatementPlan::describe()` says the plan in the words of EXPLAIN QUERY PLAN, a `PlanLine { id, parent, detail }` for
  each row.
- `StatementPlan::compile()` gives a `CompiledStatement`: a `Program` for the machine, or a `ConnectionTask`.
- `CompiledStatement::programs()` gives that program, or those of the task in the order they run.
- `StatementPlan::fixed_columns()` gives the names of the columns of an EXPLAIN, which stand in no bound statement, or
  `None` for any other statement.
- `StatementPlan::read_parameters()` gives the `PlannedParameters`: what the plan rests on of the values that the
  parameters had. `PlannedParameters::fit(&values)` says whether the plan is right with other values too, and
  `PlannedParameters::byte_count()` how much memory the values in it take.
- `plan_integrity_check(&check, &catalog, &environment)` gives an `IntegrityPlan`, whose `compile()` is the one
  `Program` that holds the databases against their schemas, in the order of their ids: their pages, the rows of their
  tables, and the entries of the indexes. It gives each message as a row, and one row `ok` where there is none in any of
  them.
- `IntegrityCheck { database, table, is_quick, most_messages }` says what it checks: one database or every one, every
  table or the one of a name, whether it leaves out the look for each entry, as `PRAGMA quick_check` does, and how many
  messages end it, over all databases together. `IntegrityCheck::of_pragma(database, value, is_quick)` reads the value
  of the pragma.
- `plan_foreign_key_check(database, table, &catalog, &environment)` gives a `ForeignKeyCheckPlan`, whose `compile()` is
  the `Program` of `PRAGMA foreign_key_check`: a row with the table, the rowid, the parent, and the number of the key
  for each row that has no parent. The rowid is NULL in a table WITHOUT ROWID. A parent that does not fit its key is an
  error.
- `PlanEnvironment { catalog, statistics, settings, parameters }` is what a plan rests on beside the statement: the
  schemas it was prepared with, what ANALYZE found out about their rows, the settings of the connection that only a plan
  reads, and the values that the parameters have right now, or fewer where the last ones have none yet. The other
  settings come with the statement.
- `Statistics` holds what ANALYZE found out, for each database. `DatabaseStatistics::queries(&schema)` gives the
  statements that read it, one for each of `sqlite_stat1` and `sqlite_stat4` that is there, and
  `DatabaseStatistics::from_rows(&schema, &rows)` takes the rows of each of them, in the same order. The samples are
  values of the indexed columns, which can be personal data. `Statistics::replace` puts that in the place of what was
  known of the database, and `Statistics::detach` forgets it. `Statistics::known_rows(&schema, &table)` is how many rows
  a table had at its last ANALYZE, for a `PRAGMA optimize`: SQLite assumes about a million where nobody counted them, and
  the answer is `None` where an index lacks statistics.
- `PlannerSettings { uses_automatic_indexes, reverses_unordered_rows, analysis_limit }` is what
  `PRAGMA automatic_index`, `PRAGMA reverse_unordered_selects`, and `PRAGMA analysis_limit` set. The first one is on in
  a new connection. An ANALYZE has the limit from the moment it is planned.
- `PlanError { kind, offset }`: `message()` gives the message of SQLite, and `offset` is the byte that
  `sqlite3_error_offset` gives. `Display` prints the same message, but for the failure of a module, the kind `Module`:
  of that `Display` and `Debug` print the `VmError` alone, since the text can name what the arguments hold.

Every public type has the lawful `Eq`, `Ord`, and `Hash`, but for these: `StatementPlan`, `CompiledStatement`,
`ConnectionTask`, `VacuumTask`, `IntegrityPlan`, and `ForeignKeyCheckPlan` hold functions and collations,
`PlanEnvironment` holds the catalog, and `PlannedParameters` holds values, of which one can be a real number.

## What a connection does itself

A program changes databases. What changes the connection is a `ConnectionTask`:

- `Attach { values }`: run the program, whose one row holds the name of the file, the name of the schema, and the key,
  which is NULL without one. Then open the database, read its schema, and put it into the `Catalog` with `attach`.
- `Detach { values }`: run the program, whose one row holds the name of the schema, then close that database and take it
  out of the `Catalog` with `detach`.
- `Pragma { database, name, value }`: read or set what the PRAGMA names. The value is a `PragmaValue` of
  `sqlite_syntax`, whose `to_text` is its text without quotes and with its minus. `read_schema_pragma` of
  `sqlite_schema` answers those that only read the schema. A virtual table asks for some within a statement, where no
  connection carries out a task: the R-tree for `page_size`, which the instruction `ReadDatabase` of `sqlite_vm` tells.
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
   WAL mode stays without INTO. While no table was ever made in the old one, its encoding is open, and so give the new
   database that of the connection: `copy` leaves it open there too, and else writes the one of the old header. Give the
   new database to the machine under the id `new_database`, by `Machine::attach_copy`.
4. Run `begin`. It begins the transaction and locks the old database for this connection alone, or only reads it with
   INTO. Where the schema moved, it answers `SchemaChanged` before it did anything: then close the new database, and go
   back to the first step with a new plan. Else run `copy`.
5. Without INTO, put the pages of the new database in the place of the old ones, before the transaction ends and its
   lock with it: a file that is exchanged behind the transaction leaves a gap for another program. That is
   `sqlite3BtreeCopyFile`, here `Machine::replace_with_copy`, which rolls the transaction back where it fails. The
   commit counts the change counter up.
6. Commit, or roll back after a failure. Then close the new database and read every schema anew, also after a failure.

For `PRAGMA integrity_check` and `quick_check`, give the database and the value of the task to
`IntegrityCheck::of_pragma`, and run the one program of `plan_integrity_check`. A number is the most messages, by the
digits that it begins with and without its sign, so `-3` is 3 and `2.9` is 2. It is 100 without one, and for 0. Any
other value is the name of a table, which counts in the database where it is found first. So is a number in quotes, one
that begins with a point, and one past 2147483647.

`PRAGMA foreign_key_check` takes the name of a table alone, a number too, so give `plan_foreign_key_check` the text of
the value. Without one it goes over the main database, or over the one that stands before its name.

BEGIN, COMMIT, and the statements of a savepoint are programs, and so are those that change the schema.

A program rests on the schemas it was planned with, and the `Catalog` is a copy of what the databases hold. A CREATE and
an ALTER TABLE have the schema read themselves: behind the cookie stands `Instruction::ReadSchema`, for which the
`SqlCompiler` of the machine puts what it read into the catalog. A schema that cannot be read fails the statement, which
undoes the change. A DROP has none, as in SQLite, and neither has a VACUUM, whose copy is no database of the catalog. So
behind each program, also one that failed, read the schema of each database anew that `Machine::take_changed_schemas`
names, and put it into the catalog with `replace`: what a DROP, a rollback, or another connection changed. The README of
[`rattlebell__sqlite_vm`](../sqlite_vm/README.md) says which these are. What was planned before a schema changed is
void, so plan it again. Where a program answers `SchemaChanged`, it did nothing yet: then prepare and plan the statement
again, as `sqlite3_step` does.

SQLite turns `SchemaSettings::creates_legacy_format` off whenever it reads the whole schema of the main database and
finds the format 4, since a VACUUM under it gives the copy the format 1, in which no index descends. So turn it off with
the first read, with a `ReadSchema` of the main database for `SchemaRowUse::All`, which an ALTER TABLE has, and with
each read behind a VACUUM, a ROLLBACK, a ROLLBACK TO, a failure that undid a change, and a change of another connection.
Leave it as it is with a `ReadSchema` for `SchemaRowUse::New`, which a CREATE has, and with the read behind an own DROP,
where SQLite reads nothing.

A program also rests on some values of its parameters. So keep a copy of `read_parameters` beside it, and ask that by
`fit` before each run with other values. Where they do not fit, plan the statement again first, else rows can be
missing. The plan rests on the whole value where it decides which rows an index has to give, such as the pattern in
`x LIKE ?`, and on a LIMIT. Where a value only tells how many rows to expect, as in `x = ? ORDER BY y`, it rests on
whether that is 0 or 1, so a change from 5 to 6 needs no new plan, and one from 5 to 1 does. With samples of an index
over `x` it rests on the whole value there too, since a frequent value can ask for another way than a rare one. Every
other parameter can take any value. `PlannedParameters` holds the values themselves, so treat it as you treat them.

The first CREATE in a database settles its encoding as that of the program, as in SQLite, also a CREATE TEMP TRIGGER for
the temporary one. Until then the header names none, and the encoding is the one of `Btree::new_database`, in which the
program has to be planned too: `Machine::set_open_encodings` gives every database that is open the encoding of the
connection. Plan every statement again where that changes.

The handle of a virtual table has to be connected before a query, an UPDATE, or a DELETE over the table is planned, else
the plan is the error of the handle, and before any other program over it is compiled, DROP TABLE and ALTER TABLE among
them, else it is `Build`. Only CREATE VIRTUAL TABLE takes a new one and connects it. DROP TABLE and RENAME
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

A connection reads the statistics with each schema it reads, and again behind each ANALYZE, those of its databases, as
SQLite does. Without them, or with those of an older schema, `plan` goes by the guesses of SQLite. A plan is right with
any, so one that was made before an ANALYZE still runs. SQLite makes it anew, by `OP_Expire`, for the sake of a better
way.

`PRAGMA optimize` is a `Pragma` task, since it is a loop over statements of its own. Behind it SQLite goes through the
tables of each database but the temporary one, or of the one that is named, and passes over those whose names begin with
`sqlite_`. It runs `ANALYZE "database"."table"` for a table that has a row and an index without one in `sqlite_stat1`.
It also does so for a table whose number of rows is 10 times as large as `sqlite_stat1` says, or a tenth of it, if a
plan of the connection rested on its statistics, or if the mask has `0x10000`. A table that `sqlite_stat1` does not name
counts as one of 1,048,576 rows there. No plan says here whether it did, so a
connection can ask that of every table, as that mask does. Unless the mask lacks `0x10`, those statements run under an
`analysis_limit` of 2000, or under that of the connection where it is from 1 to 1999. Over more than 100 trees the 2000
become 200000 divided by their number, and at least 100. With `0x01` in the mask the PRAGMA gives the statements as its
rows and runs none, and without `0x02` it does nothing. Without a mask it is `0xfffe`.

A program that breaks a constraint gives the error that the clause in force asks for, with the message of SQLite. What
ABORT, FAIL, and ROLLBACK then leave of the statement and of the transaction is the work of the machine, and so are
`changes()`, `total_changes()`, and `last_insert_rowid()`. A program names the table and the kind of each change of a
row that `sqlite3_update_hook` hears of, for the hook of `Machine::set_update_hook`.

## How it is built

1. `plan` turns the bound statement into a plan. Every choice that could change the order of rows or a line of EXPLAIN
   QUERY PLAN falls here, so a test reads it without running anything.
2. `compile` writes the program of the plan. It decides alone how one expression is computed, such as whether a
   constant is computed once or a list of IN is searched through an index, which shows in neither. The lines of
   `describe` are noted where the instructions they speak of are written, so they cannot drift from the program.

An expression of a plan is the `BoundExpression` of `sqlite_schema`, with the plan of a query in the place of each bound
one. So a query that nobody planned cannot get into a program. The plan says which places ask for the same query. Its
lines stand at the first one that `compile` comes to, and at each other one stands `REUSE SUBQUERY`.

Before `plan` chooses the loops of a query, the modules of `rewrite` turn it into an equal one that leaves more to
choose, by its text alone and in the order of SQLite. An ORDER BY that nobody sees goes. A query behind FROM goes up
into the one around it where none of the conditions of `flattenSubquery` in `select.c` is against it, and each query of a
UNION ALL into a copy of its own. So `SELECT * FROM v WHERE a = 1` over a view `v` searches the index of its table, and
EXPLAIN QUERY PLAN has no line for the view. An EXISTS over one table becomes a source of the join, whose loop ends at
the first row that it finds. Where WHERE asks for `column = constant`, its other conditions get the constant in the
place of the column. `SELECT count(*)` over a UNION ALL becomes the sum of the counts of its queries. A query that stays
behind FROM gets the conditions that the one around it has for it alone, so that it searches by them itself, and
computes no result that nobody reads.

A statement over a damaged schema can have several faults, such as generated columns that name each other. SQLite goes
on behind some of them, and the last one that it comes to counts. `compile` therefore writes the whole statement, and a
log of its faults says in the end which one that is. So `compile` and `describe` can refuse what `plan` has taken, also
with `no query solution`.

## Limits

Hostile input is an error, never a panic. The bounds of `sqlite_schema` hold for the statement. Beside them, expressions
nest at most 5,010 levels here, by the measure of `BoundExpression::levels`, else `TreeTooDeep`, so that `plan`,
`compile`, and `describe`, which go down the tree, overflow no stack of 8 MB. The deepest statement needs most of it. A
thread that `std` starts has 2 MB unless told otherwise, and an overflow of the stack ends the process, so call them on
a thread with 8 MB. SQLite takes 1,000 operations inside of each other, which are 3,000 levels at most. A query within
an expression counts for 12 levels beside those of its own expressions, and one behind FROM, a view, or a common table
for 4, so that the 999 views inside of each other that SQLite takes are planned here too. A compound counts for one
level more where its queries run one behind the other, and else for one with each merge around another one. A query is
planned anew for each place where its value or its rows are computed, and what stands inside of it with it, such as for
each term of ORDER BY that names a result with a query, for each read of a view, for each unique key that an ON CONFLICT
clause answers for, and for each place that writes the rows of RETURNING. Any other result is computed anew too for each
such term behind the first one, but not with DISTINCT. The expressions of all these plans and terms are
1,000,000 at most, else `TooLarge`. A compound of many queries with EXCEPT, INTERSECT, or different operators merges as
many times inside of each other, and one that is ordered by a COLLATE counts for 4 levels more, as a query around it. So
views that each hold such a compound can nest less deep here than in SQLite. A common table that reads itself counts for
one level more than its first queries do. So 499 views that each hold one are planned inside of each other, as in
SQLite. But where each reads the one before in a query that reads the common table too, SQLite takes 998 of them, and
here 555 of the smallest ones reach the 5,010 levels. The rows that a statement keeps of a query behind FROM, in an
ephemeral tree of `sqlite_vm`, have no bound, as in SQLite. Generated columns that name each other are written anew
wherever they are named, and a DEFAULT for each INSERT that leaves its column out and each foreign key that sets it,
with 1,000,000 expressions a statement at most, else `TooLarge`; SQLite has no such bound. Under REPLACE every unique
index writes how a row leaves the table: its entries in all the other indexes, the search for each parent
and for the children of each key, and the call of each trigger. So the program grows with the square of the number of
indexes, and with the product of it and the number of keys and triggers. An ON CONFLICT clause with DO UPDATE is written
once for each unique key that it answers for: the whole update of the other row, with all that this sets off and with
each expression of RETURNING. The changes of a statement and of all the triggers and actions that it sets off have
5,000,000 such parts at most, else `TooManyChangeParts`, which comes before any of them is written. The indexes that a
statement fills count too, and so do the tables that a VACUUM copies, and the indexes that an ANALYZE counts, with 13
parts for each column of a key. A part is a column of a row, a term of an entry, or an old column that a trigger reads,
and a search or a scan has some for each column of the key, of the table, and of the index it reads. SQLite ends
at 250,000,000 instructions. What a statement repeats of the texts and BLOBs of the schema, such as a long DEFAULT for
each index, each step of a trigger, and each foreign key that sets it, or a long name in each message and in the line of
the plan for each table that is joined, and of its own in an ON CONFLICT clause, has 250,000,000 bytes at most, all
together, else `TooManyRepeatedBytes`. The same bound holds for the lines of an EXPLAIN, whose instructions each name
the whole key that they work with.

An ANALYZE without a name changes every database but the temporary one, and a transaction of the machine changes one
such database at most. So it fails with `a transaction cannot write several databases` while another one is attached. To name
one, as in `ANALYZE main`, works.

A common table that reads itself can go on without an end, as in SQLite, and nothing here tells one that does. What ends
such a statement is the machine: an interrupt, the progress hook, or `instruction_limit` of `MachineSettings`. The rows
that wait, and with UNION each row that ever came, stand in ephemeral trees of `sqlite_vm`, so they count into its
`temporary_limit_bytes`, and past that the statement ends with `database or disk is full`. A recursion whose queue stays
short never comes to that bound.

A function over a window keeps the rows of a partition, as many as its frame can still reach, in an ephemeral tree of
`sqlite_vm`, and the rows go through a sorter first where they are not in the order of the window. Where the rows of a
frame only come and go, each does so once, so that the time grows with the number of rows. A frame with an EXCLUDE, also
`EXCLUDE NO OTHERS`, is gathered anew for each row, as in SQLite, so that the time there grows with the square of the
rows in a partition: 10,000 rows take 50,000,000 steps from `UNBOUNDED PRECEDING` on. What ends such a statement is the
same: an interrupt, the progress hook, or `instruction_limit`. The greatest and the least value of a frame that moves are
held in memory, under the bound of `sqlite_vm` for what a function holds. Calls over the same window go through the rows
together. Each other window takes a query within the one before, which counts for 4 levels and costs a copy of what the
query computes, so the 1,000,000 expressions bound how many a query can have. About 500 fit. SQLite bounds neither.

An automatic index has an entry for each row that the conditions over its table leave, with each column that the
statement reads, and it is filled the first time that its loop begins, in a trigger with each run anew. Neither SQLite
nor this package bounds its rows, nor the time to fill it. It is an ephemeral tree of `sqlite_vm` like every other one,
and `PRAGMA automatic_index = OFF` goes without it. Its columns count among the 1,000,000 expressions that
`sqlite_schema` allows a statement, since that counts each column of a table wherever the table is joined.

A RIGHT or a FULL JOIN keeps the key of each row on its right that found a match, in an ephemeral tree of `sqlite_vm`
too, and goes over those rows once more behind all loops. Neither SQLite nor this package bounds how many keys that are.
What is done with a row stands in the program once, and both passes call it. Of several such joins only the last one
searches by WHERE in its second pass, so a program holds WHERE twice at most for that.

An UPDATE of a virtual table keeps every row that changes, with all its columns, in an ephemeral tree before the module
is told of the first one, and a DELETE the key of each, unless the module says that there is one row at most. Neither
SQLite nor this package bounds them.

The Bloom filters of a statement have 1,000,000,000 bytes at most, all together, and one has no more than half of what
the others left. SQLite gives each a byte for a row that the statistics speak of, from 10,000 to 10,000,000, and one
over the rows behind an IN 10,000, so a statement with few filters has them as large here. A trigger can run inside of
itself as often as `SchemaSettings::trigger_depth` of `sqlite_schema` allows, so one of its filters counts as that many.
With the 1,000 that the setting has by default it has 500,000 bytes at most. A smaller filter spares fewer searches. It
changes neither a plan nor an answer.

Two limits of SQLite count once more for what goes up from behind FROM, with its messages: a FROM that would get 200
sources is refused with `TooManySources`, and conditions that come together to more levels than `Limit::ExpressionDepth`
with `ExpressionTooDeep`, and so is a value that goes up and gets one level too many by the COLLATE around it. As in
SQLite, 200 sources fit where there is room for them already. The second limit holds as well for each condition that
goes into a query behind FROM, or comes out of an EXISTS that joins, and for `SELECT count(*)` over a UNION ALL, whose
sum has one level more for each query of it. An EXISTS never comes to the first one, since it joins fewer than 64
sources. Three things at the very edge count for less than there, so that a statement can run here that SQLite refuses:
a list of sources that SQLite copied, as that of a view, has no room left there, a term of HAVING that moves to WHERE is
one more level, and what a query with a window behind FROM computes counts once more, to the expressions of the query
around it.

Of several conditions the package knows the height of all together alone. It counts that of one that goes into a query
behind FROM from its form, and so that of a HAVING which others come to. The name of a table before a column is a level
in the text that the form does not show, and a value in the place of a column is one that SQLite does not count. So with
conditions that are not alike, a statement some levels from the limit can run here that SQLite refuses, or be refused
where SQLite takes it.

What goes up is copied for each place that reads it, so views over each other can double an expression with each one.
The copies of a statement have 1,000,000 expressions at most. A query that needs more stays behind FROM, and so does one
that would nest the expressions deeper than the 5,010 levels. The conditions that go into a query behind FROM, the
constants in the place of columns, and the counts of the queries of a UNION ALL take from the same expressions and
levels, and stay out where these do not suffice. Where a statement comes to another limit of this package for what the
rewrites added, it is planned a second time, once, without them. This bound ends no statement by itself, but past it the
answer can be another one than that of SQLite, wherever that rests on a rewrite:

- A MATCH over a view of an fts5 table then has no table beside it that knows it, and the statement fails with `unable to
  use function MATCH in the requested context`.
- A result that nobody reads can be computed, and so can one for a row that a condition around its query leaves out. It
  ends the statement if it fails.
- A value that is another one each time, such as one of `random()`, is computed once for all places that read it, so
  that `x = x` over it gives 1 in place of 0.

Six more bounds end no statement either. Past them the plan can be another one than that of SQLite. The answer stays
right, but rows without ORDER BY can come in another order:

- A join of queries with UNION ALL is copied for each choice of one query from each of them. As in SQLite this ends once
  the statement has more than 500 queries. For a statement other than a SELECT the count can be a little higher here
  than there.
- Each side of an OR that is searched by an index of its own is searched and written with every condition around the OR.
  The ORs of one FROM look at 1,000,000 conditions at most for that, four times at each one around a side, and an OR
  past that is not searched so. What a virtual table is asked counts among them, each constraint in each question and
  the long values in it. Past the bound such a table is asked once more for what needs neither another source, nor a
  list, nor LIMIT. Where it has not answered yet for all sources together, it is asked for that before, also without
  lists and LIMIT, since a table-valued function such as `json_each` may give no row without the value of another one.
  Where samples show a guess to be wrong, all ways are weighed a second time, once, with the whole bound again, and
  each virtual table is asked anew.
- ORs inside of each other are taken apart 100 levels deep.
- From two sides that compare the same value, such as `(a = 1 AND b = 2) OR (a > 1 AND b = 3)`, SQLite takes what holds
  for both. Here 1,000 pairs of comparisons are looked at for one OR.
- An index has 1,000 samples at most, with 4,194,304 bytes together. One with more counts as an index without samples.
  ANALYZE writes 24. What a broken sample holds is read as SQLite reads it, and never past its end.
- Whether an index over an expression without a column covers a table also rests on the queries behind FROM beside it.
  10,000 of their parts are looked at for that. SQLite looks at all of them, for each level of such queries once more,
  so its time grows with the square of the levels.

A check reads a file that can be damaged anywhere. It ends for any, since a walk of `sqlite_btree` does, and gives at
most as many messages as it may. What cannot be read is a message or an error of the program. In a tree that names one
page many times, which is damage, a walk can take very long, as in SQLite.

## What is proven

`bell check` proves what the contracts in `src/` state in the words of `specs/`.

### The range of a pattern

Where a pattern of LIKE or GLOB begins with fixed characters, an index is searched between two texts in place of all
its entries. `specs/PatternRange.antt` says which texts fit the pattern in the words of `sqlite_functions`, and where
they stand in the words of `sqlite_format`. For a database of UTF-8:

- **No text that fits is lost.** Every one stands in the range, by its bytes where the case counts and by NOCASE where
  it does not. This holds for a text of valid UTF-8, and for any bytes where the beginning of the pattern is ASCII.
- **No other text is taken.** Where the plan leaves out the LIKE itself, every such text in the range fits the pattern.
- **When there is a range.** There is one exactly where the pattern begins with a character that stands for itself and
  has a next one in every encoding. A wildcard or an escape past ASCII gives none, nor does an escape that is a
  wildcard too. Over a value that is no column of TEXT, the plan does not search a range that can hold a number, such
  as that of `LIKE '1%'`.

### Figures that never stop a plan

What `sqlite_stat1` and `sqlite_stat4` hold can come from anywhere. It can make a plan slow, but in none of these parts
can it end the process:

- **Estimates.** Their arithmetic never panics, whatever the numbers. The estimate of a number is ten times its
  logarithm to the base 2, as its four highest bits give it to the nearest tenth, and never falls as the number grows.
  That of a sum does not depend on the order of the two and adds 0 to 10 to the larger one, modulo 2^16 as in SQLite.
- **A row of `sqlite_stat1`.** Reading it never panics, whatever its text holds, and gives at most as many numbers as
  asked, each from the digits at its place, modulo 2^64.
- **The samples of an index.** At most 1,000 with 4 MiB together are kept, and their bytes are counted exactly. A search
  among them gives one of them or the place behind the last, and never panics where the collations are built in.
- **The bounds of a statement.** What is taken from the expressions or the repeated bytes it may have is exactly what is
  then missing, and never more than was left. Where too little is left, nothing is taken, and the error names the bound.
- **A compound that merges.** Both halves of it have at least one query and are smaller than the whole.
- **The lines of a plan.** Each has the number of its place, from 1 on, and belongs to one before it or to none.

### Not proven yet

- The range of a pattern in a database of UTF-16. Cases over such databases hold it to the plans and rows of SQLite.
- A damaged text or a BLOB beside a beginning past ASCII. It can write a character in other bytes than UTF-8 does and
  then stands at another place of the index, where the search misses it, as in SQLite.
- The two comparisons that the planner makes of a range, and in which ranges the text of a number can stand, where an
  index has the number at another place.
- That a partial index with IS NOT NULL is used only where it holds every row that counts, and that a LEFT JOIN which
  becomes an inner one loses no row. Both rest on a walk over a `BoundExpression`, whose operands stand behind an `Arc`,
  and of such a type the checker shows a contract nothing.
- The walk over the rows of `sqlite_stat1` and `sqlite_stat4`, which finds the index that each one speaks of, and the
  reading of one column of the samples. That neither ends the process is not proven either.
- What the estimates of a real number, of the steps of a search, and of the width of an entry are, and which number an
  estimate stands for.
- What the average of a sampled column means, and how many entries a search among the samples finds before and alike.
- The words behind the numbers in a row of `sqlite_stat1`, such as `unordered`.
- That the halves of a compound are as even as in SQLite, and that a group of lines ends where SQLite ends it.
- Every other part of a plan and of a program.

## What differs from SQLite

- **The samples of `sqlite_stat4`** decide here wherever they are there. The `sqlite3` of sqlite.org does not read them,
  so over such a database this package plans as a build with `SQLITE_ENABLE_STAT4` does. That build also calls a
  function of constants while it plans, as in `x = abs(-5)`, to look for its value among the samples, and ends the
  statement there if the call fails. This package calls no function while it plans, on purpose: a call can fail, take
  long, and have effects, and it needs the connection and the `FunctionContext`, which only a running program has. So a
  plan rests on the statement, the schema, the statistics, and the bound values alone. What a function would give
  counts as a value that is not known, so another way to the rows can be chosen. An index whose samples stand under two
  names, its own and that of its table WITHOUT ROWID, has all of them here, and in SQLite as many as the first name has.
  No ANALYZE writes such rows.
- **The beginning of a pattern.** By the fixed beginning of a LIKE or GLOB SQLite searches an index, and for three
  kinds of beginnings SQLite 3.55.0 finds other rows than a scan does. In a database of UTF-16BE it misses texts that
  fit `x GLOB ?` with the value of `char(57344, 127, 127) || '*'`, and so where any other character from U+E000 on
  stands in front of the two U+007F that end a beginning. Where a pattern holds bytes that are no UTF-8, LIKE reads them
  as characters that stand at another place of the index, so the search misses a text that fits or gives one that does
  not. And over a column of numbers, such as an INT one, it misses texts that fit `x LIKE ? ESCAPE '!'` with the value
  of `'/!' || char(2047) || '%'`: the beginning ends at the escape, and the text behind all that begin with `/` is `0`,
  which such a column compares as a number. Here no beginning ends with a U+007F in such a database, none goes on past
  such bytes in any, and a range that has a number for one of its ends is not searched there, so the rows are those of a
  scan.
- **A virtual column that an index holds.** SQLite computes the expression of such a column and looks for it in the
  index. It does not find it where the column makes another value of it, as a REAL column over a CAST to INT does, or
  hides its type behind a COLLATE, or has the type ANY in a STRICT table. It has planned the index as covering all the
  same, so if that lacks what the column is computed from, SQLite ends the query by `internal query planner error`.
  This package goes to the row and answers. So it does for a partial index whose filter compares rows, such as
  `WHERE (a, b) = (1, 2)`, where SQLite fails in the same way if the index lacks one of the columns.
- **The set of an IN once more.** A copy of a query behind an IN, such as that in a result which ORDER BY names, takes
  the rows that the query itself gave, but only if no other set was written since. SQLite tells the last set by its
  number modulo 8, so in a statement with more than eight queries it can take another one for that set and still find
  the rows. A search by some values of a row in front of an IN counts as a query more. Its plan then says
  `REUSE LIST SUBQUERY` where that of this package has the lines of the query again. Where SQLite writes a set that
  reads the row around it, the first operand of a BETWEEN or a CASE, or a row in front of an IN in several places, the
  queries that it makes there for windows have new numbers at each, and here the same ones. Several rows of VALUES are
  gathered again where two loops, or a loop and a condition behind it, ask for the same ones, also for the value that
  they are in `x > (VALUES (1), (2))`, and by a search for each value of a row that it looks for, as in
  `(a, b) = (VALUES (1, 2), (3, 4))`. So are those that stand for a value in a result of the right side of a LEFT JOIN
  over which rows are gathered. And a condition such as `a IN (SELECT …)` that goes into each query of a UNION ALL
  behind FROM has its rows gathered once here, where SQLite gathers them again for a query whose `a` has another
  affinity, as a constant between columns does. Where SQLite finds the rows of a set again, it does not plan the query
  of that set once more, and here it is planned. Both take the number of rows of a view from the last plan of it, so
  behind such a set over a view two loops that cost the same can stand the other way round. The answer is the same.
- **A row of values without a row.** Where OFFSET skips every row of a query for a row of values, all its values are
  NULL here. With DISTINCT and an ORDER BY that sorts, SQLite 3.55.0 sets only the first one to NULL and keeps the
  others of the last row, if DISTINCT dropped that one. So over a table with two rows
  `(1, 3) != (SELECT DISTINCT 2, 2 FROM t ORDER BY b LIMIT 1 OFFSET 9)` is 1 there and NULL here. So it is for a single
  value too where the DISTINCT stands in a query of a UNION ALL: `(SELECT DISTINCT 1 FROM t UNION ALL SELECT 2 LIMIT 1
  OFFSET 5)` is 1 there and NULL here.
- **A row in front of IN and a compound that ends in VALUES.** Over `(a, b) IN (SELECT … EXCEPT VALUES (1, 4))` SQLite
  3.55.0 searches by some of the values with fewer results of the queries, by which EXCEPT and INTERSECT compare other
  rows, and loses rows such as `(1, 2)` once an index has `a`. Here the queries behind such an IN keep all results, so
  no such search is chosen, also for UNION, where SQLite still gives the right rows. Several rows of VALUES of which one
  computes a window are such a UNION ALL too, as in `(1, b) IN (VALUES (1, count(*) OVER ()), (1, 2))`.
- **A whole number in the GROUP BY of a query with windows.** SQLite 3.55.0 looks at the terms once more in the query
  that it makes for the windows. If a term names a result such as `1`, that counts as the place of a result again, and
  now one of that other query. So `SELECT 1, b, sum(2) OVER () FROM t GROUP BY 1` is grouped by `b` there, and
  `SELECT 5, sum(2) OVER () FROM t GROUP BY 1` fails with `1st GROUP BY term out of range`. Here each has the one group
  that it has without a window.
- **An aggregate in a compound within a query with windows.** SQLite 3.55.0 counts wrong how far out the query of an
  aggregate stands, once a query with windows holds a compound that has the aggregate in another query than its last
  one. As in `SELECT (SELECT max(t.a) UNION SELECT 1), sum(t.a) OVER () FROM t GROUP BY t.b`, it refuses that with
  `misuse of aggregate: max()`. Here the statement runs.
- **An aggregate of the query around beside a window.** In `SELECT (SELECT count(k.c) + sum(1) OVER () FROM u) FROM k
  GROUP BY k.c` the count is one of the outer query. If `k` is a view that goes up and its `c` is a constant, the
  argument names no column of `k` any more. As SQLite 3.55.0 writes the query with the window then, it takes that query
  for one with an aggregate of its own, so it has one row, also over an empty `u`. Here it has the rows of `u`. Beside
  several windows such an aggregate also keeps a view with an ORDER BY a query of its own there, as in
  `SELECT last_value((SELECT count(t.a) FROM v)) OVER (), ntile(2) OVER () FROM t`, with the same rows.
- **FILTER over a frame that begins behind its row.** For a frame such as `ROWS BETWEEN 2 FOLLOWING AND UNBOUNDED
  FOLLOWING`, without EXCLUDE, SQLite 3.55.0 has a function pass over the first two rows of a partition, which are in no
  frame, but does not count those that FILTER leaves out. So it passes over later rows in their place, which belong to
  a frame. Over the numbers from 1 to 6, `group_concat(a) FILTER (WHERE a % 2) OVER (ORDER BY a ROWS BETWEEN 2 FOLLOWING
  AND UNBOUNDED FOLLOWING)` gives `5` for the first row there, and `3,5` here. `min` and `max` are right on both sides.
- **Two faults in a query with windows.** SQLite makes a query of its own for the windows as it writes the program, and
  finds two faults only then: a HAVING whose aggregates all stand in windows, and a misused aggregate. The first of
  these is found here as the statement is planned, so that a fault of a name or a value anywhere in it goes first.
- **A row in front of IN and a compound ordered by a COLLATE.** In `(rowid, a) IN (SELECT 1, 1 UNION SELECT 2, 2 ORDER BY
  2 COLLATE NOCASE)` the compound stands behind the FROM of another query for SQLite, so that it can search by some of
  the values. Here no such search is chosen, as for any other compound. The answer is the same.
- **An aggregate function where none may stand.** `SELECT a FROM t WHERE (SELECT count(t.b) FROM (SELECT a FROM u) GROUP
  BY t.a)` counts rows of `t` in the WHERE that chooses them, which ends with `misuse of aggregate: count()`. Where the
  query behind the inner FROM goes up, SQLite 3.55.0 forgets which query the function belongs to and takes it for one
  over the rows of `u`. So it does for one of a query within the argument of another function over the same rows, as in
  `min((SELECT sum(x) + total(t.b) FROM (SELECT a AS x FROM u)))`, or it plans that query in another way.
- **COLLATE in the ORDER BY of a compound within ON, behind WINDOW, or in a trigger.** As in
  `ON b IN (SELECT 'a' UNION SELECT 'A' ORDER BY 1 COLLATE NOCASE)`, SQLite 3.55.0 merges the two queries by NOCASE
  there and takes `a` and `A` for the same row, so it loses rows. Here UNION, EXCEPT, and INTERSECT compare as they do
  anywhere else, and the order comes behind them.
- **A common table on the right side of an outer join.** Where a query of a common table reads that same table there, as
  in `t LEFT JOIN c ON t.a = c.x` or `t FULL JOIN c ON t.a = c.x` within `c`, SQLite 3.55.0 finds no match any more
  behind the first row of `t` that has none, and joins each later one with NULL. Here every row of `t` finds its match.
- **A key that is taken again.** Where REPLACE makes an UPDATE of a table WITHOUT ROWID remove a row, and what that sets
  off puts another row under the same key, the statement fails with `UNIQUE constraint failed`, as every such change
  does. For a primary key of several columns SQLite 3.55.0 misses that row: it writes over it and leaves its entries in
  the other indexes, which `PRAGMA integrity_check` reports. So it is with a UNIQUE column of such a table whose row a
  trigger keeps by `RAISE(IGNORE)`: SQLite takes the change, and the index has the value twice.
- **Faults of an upsert.** Where the query of an INSERT has no solution for its INDEXED BY, and an ON CONFLICT clause is
  wrong too, the clause is named first, and SQLite names the query first.
- **COLLATE in an aggregate.** Where a query with GROUP BY reads a value such as `typeof(a) COLLATE NOCASE` from an
  index over it, as in `sum(typeof(a) COLLATE NOCASE = 'REAL')`, SQLite 3.55.0 loses the collation and compares by
  BINARY, so that the index changes the answer. Here the comparison goes by the collation that the statement names.
- **The type of a query that is compared.** A query over a query within an expression does not know the types of the
  columns of a query behind the FROM around it, in SQLite either. But where the inner one goes up, SQLite finds the type
  while it writes the query, and what compares the whole query behind that uses it: `(SELECT y FROM (SELECT o.x AS y
  FROM k)) = '2'` over `(SELECT a AS x FROM t) AS o` with an INTEGER `a` holds there for 2. Here it compares by no type,
  as SQLite itself does where such a query stands in front of an IN, and holds for no row.
- **A value that goes up into a query with windows.** SQLite compares the windows of a query within an expression before
  the queries behind the FROM around it go up. So over `(SELECT a AS v, a AS y FROM t)` the calls in `(SELECT sum(1)
  OVER (PARTITION BY v) - count(1) OVER (PARTITION BY y) FROM u)` go through the rows one after the other there. Here
  both windows read `a` by then, so the calls go through them together.
- **A value with a query beside an OR.** In `SELECT (SELECT count(*) FROM (SELECT (SELECT p.c * 10) AS y FROM p WHERE
  a = 1 OR b = 2) WHERE y = q.y) FROM q` the inner query goes up, and SQLite 3.55.0 does not see any more that the
  condition on `y` holds one. So it checks it within the search for each side of the OR, and writes the query in it for
  the first side alone. That one reads `c` from the index of the first side then, also where the other side searches
  another index, and rows are lost if `c` has another place there. Here each side has the query for itself. Where it
  reads nothing of `p`, the rows are the same, and only the plan of SQLite says `REUSE SUBQUERY`.
- **A value of a LEFT JOIN that is a query or random.** Where `v` of `(SELECT a, (SELECT 7) AS v FROM t)` comes from the
  right side of a LEFT JOIN over which rows are gathered, a query within an expression can read it, as in
  `SELECT (SELECT sum(1) OVER w - count(v) OVER w FROM u WINDOW w AS (PARTITION BY v)) … GROUP BY p`. SQLite takes the
  reads of `v` for the same value then, so both calls go through the rows together, and those of `random()` too, so that
  `GROUP BY v ORDER BY v` sorts once. Here each call goes through the rows by itself, and `random()` is sorted twice.
  SQLite in turn sorts the one row of `SELECT DISTINCT v … ORDER BY v` once more. The answers are the same but for
  `random()`.
- **Conditions over the rows of a RIGHT JOIN without a match.** SQLite checks a condition with a query that reads the row
  around it behind the others. For these rows, and for the sides of an OR over them, it decides that once it has written
  the join. A rewrite can have taken that query out of the condition by then: an EXISTS that joined the rows around it, or
  a result or an ORDER BY that nobody reads. Here it is decided before the queries in the conditions are rewritten. So
  `(SELECT 1 FROM t WHERE a = 77 AND EXISTS (SELECT 1 FROM u WHERE x = a))` is checked at its place there, and behind the
  others here, which the plan shows. The rows are the same, but the order can decide between an answer and an error. With
  that condition in the place of `…`, `SELECT t.a FROM u RIGHT JOIN t ON u.x = t.a + 1000 WHERE … AND
  json_extract(coalesce(u.y, t.b), '$.x') IS NULL` gives no row in SQLite. Here it ends with `malformed JSON` where a `b`
  is no JSON.
- **A fault in an order or a result that nobody sees.** Where the rows of a query behind FROM are joined to others,
  SQLite leaves out its ORDER BY before it looks for a misused aggregate or a row value out of place in it. So
  `SELECT 1 FROM v, t` over `CREATE VIEW v AS SELECT 1 AS y FROM t ORDER BY avg(c)` runs there. Here `sqlite_schema`
  refuses it with `misuse of aggregate: avg()`, as its README says under "A fault in a value nobody needs". So it does
  with a result that nobody reads, as in `SELECT b FROM (SELECT b, (SELECT 1, 2) FROM t LIMIT 9)`, which SQLite leaves
  out before it counts the results of the inner query, and here ends with
  `sub-select returns 2 columns - expected 1`.
- **A list for a virtual table.** A module can take the whole list of any IN at once. SQLite lets it do so only for the
  first 32 constraints of a question.
- **LIMIT for a virtual table beside a long ORDER BY.** Neither side tells a module of an ORDER BY of more than 63 terms.
  SQLite passes it LIMIT and OFFSET all the same, so it can stop at rows that are not the first ones of that order. Here
  it gets neither.
- **An UPDATE with FROM of a virtual table that fails.** Within a transaction SQLite takes no savepoint for it, so the
  rows before the one that failed stay changed under ABORT, and a full disk costs the transaction. Here none of them
  does, as in any other statement of several rows, and the transaction goes on.
- **A column beside an aggregate function in an UPDATE with FROM of a virtual table.** SQLite gathers a column once, by
  the first value that names it. For a column that gets no value and stands before the one that does, that is the
  reading for which a module such as FTS5 leaves the value out. So `UPDATE ft SET b = a || max(w) FROM s WHERE
  k = ft.rowid` sets `b` to NULL there, and to the text of `a` with the greatest `w` behind it here.
- **An aggregate function behind the name of a result.** In a query whose value a function such as `json_array` takes
  with its subtype, SQLite asks for the subtype too where an expression names the result, as with `r` in
  `HAVING r > 1`. A bound expression does not say that a name stood there, so the function counts as another one and is
  computed twice, and with DISTINCT its line stands twice in the plan. The rows are the same. Over a value that can be
  another one each time, as in `count(DISTINCT random() % 2)`, the function is computed once, also where the statement
  writes it twice, of which SQLite makes two. A term of ORDER BY that is the name alone has the function once.
- **`json` of a table-valued function behind a RIGHT JOIN.** Where the argument of `json_each` or `json_tree` is
  computed, SQLite can read another text than that argument in the hidden column `json`, since the table keeps no copy
  of it. Here it is the argument.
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
  with `table vacuum_db92099c92c285b0.t has 1 columns but 2 values were supplied`. Here it works. It works too for a
  table whose generated columns read each other, which only `PRAGMA writable_schema` can make, where SQLite says
  `generated column loop on "d"`.
- **ANALYZE** writes no `sqlite_stat4`, and where that table is there from another build, it deletes the rows as SQLite
  without `SQLITE_ENABLE_STAT4`, such as the `sqlite3` of sqlite.org, does. So behind it a plan goes by `sqlite_stat1`
  alone. The order of its rows in `sqlite_stat1` can be another one where the connection dropped a table before, as
  `sqlite_schema` says. Under `PRAGMA analysis_limit` SQLite can go round for ever in an index whose entries are out of
  order. Here the statement then ends with `database disk image is malformed`.
- **Statistics that go.** SQLite keeps the `sz=` of an index, and the number of rows of a table that has none in
  `sqlite_stat1` any more, until it reads the schema again. Here both go as the statistics are read again, so behind a
  second ANALYZE the two can choose other loops.
- **The checks over a damaged page** give the messages of SQLite in its order until they come to a cell or a header
  that `sqlite_btree` refuses, such as a cell that begins outside its page or runs past its end. There the program ends
  with `database disk image is malformed`, as an error, and SQLite goes on with the bytes that it finds. So it does with
  a key whose header states a length of 0 or that has a value of the reserved types 10 and 11, as the README of
  `sqlite_vm` says. `typeof`, `octet_length`, and the `length` of a blob read the whole value here in every statement,
  and `IS NULL` does in a CHECK. So a damaged overflow chain ends them, and SQLite looks at the header alone. Where the
  file ends within a page, the rest of that page is 0 here, and SQLite can fail with `disk I/O error`.
- **The checks of a value.** Where a computed real in an index differs from that of the row in its last bits alone, both
  say that the index `stores an imprecise floating-point value`. If the index or its column names `COLLATE BINARY`,
  SQLite says `values differ from index` too. This package takes that for the collation it has without the words, for
  which both say no more.
- **A check of a table without a tree**, whose row in the schema names no page, is refused before it runs.
- **The numbers of the lines** count from 1. SQLite takes the address of an instruction for each. What belongs to what
  is the same. `notused` is 0, where SQLite shows the cost that it estimates for a loop.
- **The number of the plan of a virtual table** stands in its line as a decimal one, as in `VIRTUAL TABLE INDEX 3:`.
  SQLite shows it as `0x3` where the module asks for that by `SQLITE_INDEX_SCAN_HEX`, as `dbstat` and `generate_series`
  do. A plan of `sqlite_vm` has no such flag yet.
- **EXPLAIN of a PRAGMA** does nothing. SQLite sets some of them already as it prepares them, so
  `EXPLAIN PRAGMA foreign_keys = ON` sets it there.
- **A half-read EXPLAIN** stands in nobody's way, since it uses no database. In SQLite one of a statement that would use
  a database counts as a reader, so a DROP TABLE beside it is refused with `database table is locked`.
- **The opcodes** are those of `sqlite_vm`, and so are their operands, their number, their order, and their addresses,
  which begin anew with each routine. Within one expression, how often a function is called and which error comes first
  follow SQLite. Over the rows of a query both also depend on the way to them and on the terms of WHERE.
- **What only saves time.** `OP_SeekScan` and `OP_DeferredSeek`, which help some searches, have no counterpart, and
  neither have two more steps of SQLite. Where an inner loop finds nothing for a key that only an automatic index gives,
  SQLite deletes that entry of the index, so that later rows do not search for the key again. And it asks a Bloom filter
  of 64 KB before it looks up whether a row of a RIGHT JOIN had a match. None of them shows in a plan or in an answer.

## License

Apache License 2.0, see [LICENSE](LICENSE).
