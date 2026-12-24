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
  - `ComputedColumns` finds the faults of generated columns and the order they are computed in, and
    `BoundTable::fits_rows_of` whether the rows of one table can go into another one as they are.
- fold tests for NULL and check rows of VALUES as SQLite does (#23)
  - `BoundSource` has the field `named_columns`: the columns of it that the statement names, also where no expression is
    left that reads them.
  - `BoundUpdate::from` is an `Option<BoundJoinedRows>`, `None` without a FROM clause. Its `sources` begin with the
    target, a view with its query, and `query` and `is_aggregate` stand there and no longer in the `BoundUpdate`.
  - The query of a `BoundView` holds the WHERE of the statement and so gives only the rows that this keeps. The `filter`
    of the `BoundUpdate` or the `BoundDelete` is asked once more over them. An UPDATE with a FROM clause has no query
    there.
  - `BoundInsert` has the field `is_whole_source`, which marks a query that gives one table as it is, and
    `BoundTable::matching_indexes` names the index of that table for each one of the target.
- build on `rattlebell__sqlite_vm` 0.3.0 and `rattlebell__sqlite_functions` 0.3.0 (#24)
  - The functions and the virtual tables it takes in are those of these versions, whose `CallError` has an
    `Option<String>` as its `text`.

### Fixes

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
