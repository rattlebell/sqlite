# @rattlebell/sqlite_planner

The [query planner](https://sqlite.org/queryplanner.html) of SQLite 3 for Rattle. It takes a statement in which every
name is bound, as `prepare` of `sqlite_schema` gives it, chooses how it is carried out, and writes the program that
`sqlite_vm` runs. It does no IO: a plan is a value, and so is a program. A statement that SQLite refuses is an `Err`
with the message of SQLite, never a panic.

**An error can hold names and text of the statement and of the schema**, exactly where the message of SQLite does, and
so can the lines of a plan. Treat them as you treat the statement and the schema, which can hold personal data.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet.

This version plans a query over one table by its rowid or by a scan, and what needs no table. Everything else is an
`Err` of the kind `Unsupported`, which names what is missing.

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
- `PlanEnvironment { catalog }` is what a plan rests on beside the statement: the schemas it was prepared with. The
  settings of the connection come with the statement.
- `PlanError { kind, offset }`: its `Display` is the message of SQLite, and `offset` the byte that
  `sqlite3_error_offset` gives.

Every public type has the lawful `Eq`, `Ord`, and `Hash`, but for these: `StatementPlan`, `CompiledStatement`, and
`ConnectionTask` hold functions and collations, and `PlanEnvironment` holds the catalog.

## What a connection does itself

A program changes databases. What changes the connection is a `ConnectionTask`:

- `Attach { values }`: run the program, whose one row holds the name of the file, the name of the schema, and the key,
  which is NULL without one. Then open the database, read its schema, and put it into the `Catalog` with `attach`.
- `Detach { values }`: run the program, whose one row holds the name of the schema, then close that database and take it
  out of the `Catalog` with `detach`.
- `Pragma { database, name, value }`: read or set what the PRAGMA names. `read_schema_pragma` of `sqlite_schema` answers
  those that only read the schema.

BEGIN, COMMIT, and the statements of a savepoint are programs.

## How it is built

1. `plan` turns the bound statement into a plan. Every choice that changes the order of rows, the cost, or a line of
   EXPLAIN QUERY PLAN falls here, so a test reads it without running anything.
2. `compile` writes the program of the plan and chooses nothing. The lines of `describe` are noted where the
   instructions they speak of are written, so they cannot drift from the program.

An expression of a plan is the `BoundExpression` of `sqlite_schema`, with the plan of a query in the place of each bound
one. So a query that nobody planned cannot get into a program.

## Limits

Hostile input is an error, never a panic. The bounds of `sqlite_schema` hold for the statement. Beside them, expressions
nest at most 5,000 levels here, by the measure of `BoundExpression::levels`, else `TreeTooDeep`. SQLite takes 1,000
operations inside of each other, which are 3,000 levels at most. Generated columns that name each other are written
anew wherever they are named, with 1,000,000 expressions a statement at most, else `TooLarge`; SQLite has no such bound.

## What differs from SQLite

- **This version** scans a table for a range of its rowid, where SQLite searches, and sorts where the rowid or an
  equality in WHERE gives the order already. Where WHERE compares a column or a row by equality, SQLite asks for its
  other terms in another order, so another error can come first.
- **The numbers of the lines** count from 1. SQLite takes the address of an instruction for each. What belongs to what
  is the same.
- **The opcodes** are those of `sqlite_vm`, and so is their number and their order. What runs, how often a function is
  called, and which error comes first are the same.
- **`OP_SeekScan` and `OP_DeferredSeek`** have no counterpart. They save time in some searches and show neither in a
  plan nor in an answer.

## License

Apache License 2.0, see [LICENSE](LICENSE).
