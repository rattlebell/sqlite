# Changelog

What changed for a user of `rattlebell__sqlite_schema` in each release, the newest first.

## 0.2.0

### Breaking changes

- open the bound statement to a planner (#22)
  - `BoundExpression`, `BoundExpressionKind`, and every type that holds an expression or a subquery in one take the form
    of a query as a parameter, `Q = BoundSelect`, and so do `ResultOrder`, `OrderedValue`, and `BoundLimit`.
  - The children of these kinds, `BoundCore::Query`, the query of a `BoundSourceKind` and of a `BoundView`, and
    `InsertedRows::Query` are held in an `Arc` in place of a `Box`.
  - `BoundExpressionKind` has the kinds `Element` and `IfMatched`, which `prepare` never gives, and `MissingFunction`
    holds a `BoundMissingCall` with the arguments. `parts`, `operands`, `subquery`, `levels`, `descent`,
    `expressions_outside_queries`, `try_map_parts`, `parts_mut`, and `try_rewrite` go through a tree, and `likeness`,
    `computed_part`, `value_count`, `value_types`, `BoundSelect::last_result`, and `ComparisonRule::between` answer what
    SQLite makes of it.
  - No source and no query stands twice in a statement any more, also not in a window that several calls name, which
    counts at each of them for `TooLarge` and `TreeTooDeep`. `Numbering` gives further ones their numbers and copies a
    query.
  - `BoundCommonTable::use_count` counts what the copies read that SQLite makes while it resolves the names, such as the
    one behind an alias, and `read_common_tables` gives what a copy adds to it that is made while the statement is
    planned.
  - `PreparedStatement` has the fields `numbering` and `settings`.
  - `BoundSource::name` is a `SourceName`, which `BoundUpdate` and `BoundDelete` have too.
  - `ModuleTable` has the field `handle`, the `VirtualTable` of `sqlite_vm`, and `DeclaredTable::handle` gives it back.
    `ModuleCall` is the `DeclaredTable` with its `ModuleWork`: `Create`, `Destroy`, or `Rename`. `ModuleTable`,
    `DeclaredTable`, and `ModuleCall` have no comparison any more.
  - A COLLATE behind the first value of a row counts in what compares the outcome of the row, as in SQLite: `y = ((1, 2)
    IS (1, 2 COLLATE rtrim))` compares by `BINARY`, whatever the collation of `y` is.
  - `QueryFault::IndexOfRecursion` is `QueryFault::NoQuerySolution`.
  - `ComputedColumns` finds the faults of generated columns and the order they are computed in.
- fold tests for NULL and check rows of VALUES as SQLite does (#23)
  - `BoundSource` has the field `named_columns`: the columns of it that the statement names, also where no expression is
    left that reads them.
  - `BoundUpdate::from` is an `Option<BoundJoinedRows>`, `None` without a FROM clause. Its `sources` begin with the
    target, a view with its query, and `query` and `is_aggregate` stand there and no longer in the `BoundUpdate`.
  - The query of a `BoundView` holds the WHERE of the statement and so gives only the rows that this keeps. The `filter`
    of the `BoundUpdate` or the `BoundDelete` is asked once more over them. An UPDATE with a FROM clause has no query
    there.
- build on `rattlebell__sqlite_vm` 0.3.0 and `rattlebell__sqlite_functions` 0.3.0 (#24)
  - The functions and the virtual tables it takes in are those of these versions, whose `CallError` has an
    `Option<String>` as its `text`.
- tell a planner what a change touches (#26)
  - `BoundUpdate` and `BoundUpsertUpdate` have the field `changed`, the `ChangedColumns`: which columns change with the
    generated ones that rest on them, whether the row moves or is written again for a foreign key, which expressions
    name what changes, and which indexes that touches.
  - `BoundExpressionKind::Refused` holds a `BoundRefusal`, the fault with the columns that the expression names, in
    place of the fault alone.
  - `InsertedRows` has the variant `Row` with the values of `VALUES (…)` with one row, which was a `Query` with columns
    that nobody named.
  - `BoundInsert` has the fields `transfer`, a `RowTransfer` where the rows of a whole table go in as they are, with the
    index of the source for each one of the target, and `is_alone`, whether nothing but its one row changes in the whole
    statement.
  - `KeyPair` has the field `is_searchable` and the method `condition`, which compares the key of a parent with a column
    of a child as SQLite does. The filter of the action of a foreign key is made of it, so it can hold a second condition
    by which an index of the child serves, and those of several columns are joined by AND. So is the condition by which
    the action of an UPDATE looks for a new key, which was one comparison of two rows.
  - `Table::is_own_tree`, `rowid_conflict`, `is_autoincrement`, and `can_be_null`, `BoundTable::own_index`,
    `BoundExpression::can_be_null`, and `DatabaseSchema::sequence_table` answer what the definition says of a row.
  - `Column` has the field `declared_collation`, an `Option`, in place of `collation`, which is a method now and gives
    `BINARY` where the text names none.
  - The value of a generated column that is a name alone, as in `AS (x)`, is the `Plus` of that column, as in SQLite.
    The text stays as it is written.
  - `Uniqueness` has the field `has_no_nulls`, whether SQLite knows that the key of the index is never NULL.
  - An expression in the key of an index keeps its COLLATE, in the `Index` and in the `BoundIndex`.
- complete what a planner asks of a statement (#32)
  - `BoundStep` has the variant `Nothing` for an INSERT of a trigger that the authorizer leaves out, which was not among
    the steps. `changes()` is 0 behind it.
  - `RowCheck` has the field `refused`, the `RefusedRows`, in place of `fault` and `message`: `Every` row, each that is
    `Judged` by a fault, or each that is `Searched` for with a query, whose constant parts are computed over an empty
    table too. `Every` and `Judged` fail with `SQLITE_ERROR` and their message. `Searched` has no message and fails with
    the bare `SQLITE_CONSTRAINT`, and so does `Judged` where its message is `None`, which it is for a generated column
    of the wrong type in a STRICT table.
  - `DatabaseChange` has the field `is_only_statement`, whether no other statement of the connection may run. DROP COLUMN
    sets it also for a VIRTUAL column, for which `work` is empty.
  - `BoundCall` has the field `is_infix`, whether LIKE or its kin stands between the operands, and the method
    `overloading_argument`, the argument whose virtual table can give a function of its own. `x NOT LIKE y` counts as
    not infix, since SQLite marks the NOT there. `likeness` does not ask for `is_infix`, as SQLite does not.
  - `PreparedStatement::row_programs` has the order of SQLite: an UPDATE and a DELETE have all their triggers first, the
    newest first whatever the time of each, then those of a replaced row, then the actions of foreign keys. The lists of
    `RowEffects` name them as before.
  - `BoundExpression::compared`, `binary`, and `joined`, `RowField::of`, and `SourceName::of` are public.
  - `BoundStatement::Vacuum` has the field `copy`, the `DatabaseChange` of the new database, and `DataWork` has the
    variant `CopyTable`. VACUUM refuses a schema with a row that does not stand for the object of its name.
  - `BoundAssignment::value` is an `AssignedValue`: `Given` with the expression that stood there, or `Default` where a
    foreign key sets the DEFAULT of its column, which stands in the `BoundTable` of the target and was copied for each
    key.
- prepare a statement that runs within another one (#44)
  - `Environment` owns its parts, each behind an `Arc`, and has no lifetime. To move over, put the functions, the
    collations, the modules, and the authorizer behind an `Arc`, which asks each to be `Send + Sync`, and write
    `Environment` in place of `Environment<'_>`. A connection that changes its functions puts the changed registry
    behind a new `Arc`.
  - `Environment` has the field `is_within_statement`, `false` for a statement of the application. With `true`, as for
    the SQL of a virtual table, defensive mode keeps no shadow table from the statement. The read of the schema behind
    a plan that a statement carried out takes `true` too.
  - `Environment` has the field `text`, the `TextSettings` of `sqlite_vm`: what the SQL of a virtual table may use, as
    its module says. The default is what a statement of the application may.
  - `DatabaseSchema::read` takes the encoding that a database without a page gets with its first change, which was
    always UTF-8.

### Features

- prepare a statement that runs within another one (#44)
  - `Environment::is_same` tells whether what was prepared under one environment still holds under another.
  - `SchemaRows` collects the rows of a schema table that a program reads, and refuses more than the database can hold.
    `SchemaHeader::empty` is the header of a database without a page.
  - `DatabaseSchema::opened` gives the `OpenDatabase` that the schema is of.
- complete what a planner asks of a statement (#32)
  - The statement VACUUM holds the trees and the rows that the new database gets, and the tables to copy, in the order of
    SQLite.

### Fixes

- prepare a statement that runs within another one (#44)
  - VACUUM of a database in a format below 4 is taken where the row of a view or a trigger is damaged, which was read
    past under `writable_schema`, also once that is off again. SQLite copies these rows unread.
  - Such a VACUUM is taken in defensive mode too where a trigger of a shadow table is there from before the mode.
- complete what a planner asks of a statement (#32)
  - DROP TABLE deletes the rows first also where the only foreign key that names the table cannot be bound, so
    `ImplicitDelete::needs_open_violation` is false there.
  - What DROP TABLE, DROP INDEX, a rename of a table, and ANALYZE change in `sqlite_sequence` and in the tables of the
    statistics looks at the foreign keys that name these tables. So one that cannot be bound is refused with
    `foreign key mismatch`, and the actions of the others stand in `effects`.
  - DROP TABLE, DROP INDEX, a rename of a table, and ANALYZE refuse a view under the name of a table that they change, as
    in `cannot modify sqlite_sequence because it is a view`, and a rename refuses a generated column `name` of
    `sqlite_sequence`. Only `writable_schema` can make either.
  - Of several faulty triggers of an UPDATE or a DELETE the newest one is reported, whatever its time, where a BEFORE
    trigger went first. A fault of the statement itself goes before both, and so does a foreign key that cannot be bound.
  - In the condition by which the action of a foreign key finds its rows, the value of the parent has the type of its
    column. So a parent that holds the number 2 in a column without a type keeps a child with the text `'2'`.
- tell a planner what a change touches (#26)
  - `INSERT INTO a SELECT * FROM b` between tables of one shape is taken where SQLite copies the rows whatever stands
    in the target, also with generated columns, with a HAVING or an ON CONFLICT clause that it does not read then, or
    with more columns than `Limit::Columns` lets a result have.
  - An UPDATE that names the rowid more than once keeps it where the authorizer ignores the last of these names.
  - A foreign key over so many columns that the condition for it is higher than the limit on expressions is refused, as
    in SQLite.

- fold tests for NULL and check rows of VALUES as SQLite does (#23)
  - In a WHERE, `x IS NULL` of a column that is never NULL is the `Plus` of a 0, and reads no row of a query around it.
  - `VALUES (1), ((1, 1) = (1, 2, 3) OR 2)` is taken, since nothing needs the comparison that is wrong. Where the
    row itself needs it, the statement is refused even if nobody needs the row, as in
    `1 OR (VALUES (1), ((1, 1) = (1, 2, 3)))`.
  - `MAXIMUM_SIZE` is the limit that `TooLarge` names.
  - `BoundExpression::without_marks` gives an expression without COLLATE and without `likely` and its kin.

## 0.1.0

### Features

- add the package rattlebell__sqlite_schema (#19)
