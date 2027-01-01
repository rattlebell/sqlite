# Changelog

What changed for a user of `rattlebell__sqlite_schema` in each release, the newest first.

## 0.3.0

### Breaking changes

- build on `rattlebell__sqlite_format` 0.3.0, `rattlebell__sqlite_functions` 0.4.0, `rattlebell__sqlite_syntax` 0.3.0,
  and `rattlebell__sqlite_vm` 0.4.0 (#137, #143, #162)
  - The statements, the functions, the virtual tables, and the values that it takes and gives are those of these
    versions. A program that names one of the four packages itself raises it along, and changes nothing else for this
    package.

### Features

- prove that a damaged schema table stays within its bounds (#181)
- prove where a name is looked for and what ATTACH changes (#179)
- prove how names are found and what affinity a type has (#177)
- tell how high the conditions and the results of a query are (#112)
  - `Numbering::condition_height` gives the levels that WHERE and the conditions of the joins of a query have together,
    by the count of `Limit::ExpressionDepth`, and `Numbering::result_height` those of one of its results.
    `Numbering::next_copy_of` numbers a copy of a query, which has the same, and `Numbering::note_condition_height` and
    `Numbering::note_result_height` take a new height where a value took the place of a column alone.

### Performance

- find what counts of a long condition in one pass (#114)
  - `BoundExpression::computed_part` looked at the operands of ANDs and ORs in one another once more for each of them. A
    planner asks for it at every one, so a condition with 990 times `AND 1` behind it took seconds to plan.
    `BoundExpression::constant_truth`, which is new, tells of a number whether it decides, and how.

### Fixes

- read past the damaged rows of a schema as SQLite does (#171)
  - A `CREATE TRIGGER` that is refused no longer keeps its name, so a sound trigger of the same name behind it is there.
    It counted as damaged and was missing.
  - Of several indexes of a table that share a root page each one is told as damaged, where only the first two were.
- end a change that an authorizer ignores in part as SQLite does (#117)
  - An UPDATE whose INTEGER PRIMARY KEY is ignored leaves the rowid as it is, but still looks at the foreign keys over
    the column. An INSERT whose own query is ignored ends there, with `changes()` at 0.
- rename with a virtual table what it keeps, and nothing else (#119)
  - `ALTER TABLE … RENAME TO` goes by `keeps_shadow` of `rattlebell__sqlite_vm`. It took every table with the name of a
    shadow table for one that gets a new name, so a table of the user under such a name, or a view over it, had the
    rename refused.
  - What a virtual table in the place of a shadow table keeps gets a new name too, so a view over it is in the way of
    the rename, as in SQLite. It was left behind broken.
  - A new name that the same rename frees is in no way, so a table such as `a_rowid` of an R-tree can become `a`. Whether
    the name is free in time is up to the module, whose statement fails as it runs.
  - `Modules::find_kept` gives the handle of such a table. By default it asks `declare`. A connection whose `declare`
    fails a statement over a table that it cannot connect answers it by itself.
- count a column, a literal, or a call without arguments alone as one level against `Limit::ExpressionDepth` wherever
  SQLite does (#112)
  - In a view or a trigger that holds in a common table, a window, a FILTER, and the ORDER BY of a call, for a SELECT
    that is a step of a trigger, and behind ON CONFLICT there. `count(*) OVER ()` and `count(*) FILTER (…)` count so
    everywhere, and so does all that ALTER TABLE reads. A text at the very edge of the limit can be refused by that.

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
    `computed_part`, `value_count`, `value_types`, and `ComparisonRule::between` answer what SQLite makes of it.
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
  - The functions and the virtual tables it takes in are those of these versions, whose `CallError` need not have a
    text.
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
- answer what a planner asks of groups, entries, and statistics (#44)
  - `BoundQuery::group_by` holds a `GroupTerm` for each term: the `SortTerm`, and the result that it stands for. SQLite
    reads that result from the group where it is, behind COLLATE and `likely` with its kin, no plain column of a source
    of the query. A COLLATE around a term that is a result by its name or its text stands twice there, as in SQLite.
  - `OrderedValue::Result` has the named fields `column`, the `ColumnIndex` it held, and `is_collated`, whether a
    COLLATE stands around the term, written there or by the alias of a query around this one.
  - `BoundSelect` has the field `names_inside`. Where SQLite reads a compound through `SELECT * FROM (…)` to order it, it
    holds what the columns are called there, and `is_ordered_outside` answers `true`. Whoever builds a `BoundSelect` sets
    it to `None` for a query that is no such compound. `BoundSelect::of_source` is public and builds one over one source
    from its results and its filter.
- answer what a planner asks of a change and of a folded number (#50)
  - `BoundExpression` has the field `is_folded`, whether it is a 0 or a 1 that the parser of SQLite has in place of a
    condition, such as `x IN ()`. `likeness` does not ask for it. `BoundExpression::plain` sets it to `false`.
  - `BoundUpdate` and `BoundDelete` have the field `named_columns`: the columns that WHERE names, by which SQLite asks
    whether an index covers the search of the rows. That of a `BoundUpdate` is `None` with a FROM clause, whose first
    source has them.
  - `BoundView` has the field `affinities`, the type that each column of the view prefers. An UPDATE converts its new
    row by them.
- follow SQLite in calls with OVER and odd names (#55)
  - `Environment::functions` is the `FunctionRegistry` of `sqlite_functions` itself, and the trait `Functions` is gone.
- list the pragmas that read the schema (#52)
  - `read_schema_pragma` gives the rows alone, a `Vec<Vec<Value>>`, and `PragmaRows` is gone. `SchemaPragma::columns`
    names the columns, also before a statement runs.
- complete what a planner asks of constants and triggers (#61)
  - `BoundExpression` has the field `decides_nothing`, whether it is a number that decides no AND and no OR.
    `computed_part` keeps both sides beside it, and `likeness` does not ask for it. `BoundExpression::plain` sets it to
    `false`.
  - `BoundExpression` has the field `on`, an `Option<OnClause>`: whether it is written in the ON of an `Inner` or of an
    `Outer` join, but for what an alias brings there. The equalities of USING and NATURAL have it too, and so do the
    arguments of a table-valued function behind a LEFT, RIGHT, or FULL JOIN. No number in the ON of an outer join decides
    an AND or an OR for `computed_part`, and `likeness` does not ask for it. `BoundExpression::plain` sets it to `None`.
  - `BoundQuery` has the field `original`, the number of the query that it is a copy of, or its own. `Numbering::renew`
    keeps it, and the queries behind an alias, in a window with a name, and of a common table that is read again have
    that of the first ones.
  - `BoundAggregate` and `BoundWindowCall` have the field `written`, a `WrittenName` with the name of the function as the
    statement has it and its place, which was the `offset` of a `BoundWindowCall`.
  - `RowEffects` has the field `triggers`, one list of a `RowTrigger` for each trigger in the order of SQLite, in place
    of `before` and `after`. The time of each is its `is_before`.
- prepare a statement that runs within another one (#49)
  - `Environment` owns its parts, each behind an `Arc`, and has no lifetime. To move over, put the functions, the
    collations, the modules, and the authorizer behind an `Arc`, which asks each to be `Send + Sync`, and write
    `Environment` in place of `Environment<'_>`. A connection that changes its functions puts the changed registry
    behind a new `Arc`.
  - `Environment` has the field `is_within_statement`, `false` for a statement of the application. With `true`, as for
    the SQL of a virtual table, defensive mode keeps no shadow table from the statement. The read of the schema behind
    a plan that a statement carried out takes `true` too.
  - `Environment` has the field `text`, the `TextSettings` of `sqlite_vm`: what the SQL of a virtual table may use, as
    its module says. The default is what a statement of the application may.
  - `DatabaseSchema::read` and `ReadError` are gone, and with them the dependency on `rattlebell__sqlite_btree`. To move
    over, read the header and the rows of the schema table by a program of the machine, and collect them in
    `SchemaRows`.
  - `DatabaseSchema::from_rows` takes `SchemaRows` in place of a `Vec` of rows and a header, so that their memory is
    bounded whoever reads them. `SchemaRows::push` stands in for `SchemaRow::from_values`.
- show functions and virtual tables by their names (#67)
  - `BoundFunction` is gone. The `function` of a `BoundCall`, a `BoundAggregate`, and a `BoundWindowCall` is an
    `Arc<FunctionDefinition>`, which reads the same and whose `Debug` prints the name too.
- let a module declare its table by SQL (#69)
  - `ModuleTable` and `DeclaredTable` have no `row_key` any more. The `TableDeclaration` says it, as
    `KeyDeclaration::Integer`.
- build on `rattlebell__sqlite_syntax` 0.2.0 (#69)
  - The `Text` and the `Limits` it takes are those of this version.
  - The `direction` of an `IndexTerm` and of a `SortOrder` is a `SortDirection` of `sqlite_format`.
- tell which unique index was made before the value of its column (#75)
  - `Uniqueness` has the field `is_before_value`, whether it is the UNIQUE of a generated column in front of its
    `AS (…)`. SQLite does not look for the expression of the column in the entries of such an index.
- say as values which constraint was broken (#91)
  - `BoundRaise` has the new variant `Restricted`, by which the action of a foreign key with RESTRICT keeps its row. It
    was `BoundRaise::Error` with a text.
  - `Check::label` is gone. `name` and `condition` say the same, and `BrokenConstraint` of `sqlite_vm` makes the text of
    SQLite of them.
- tell which foreign keys a change cannot leave broken (#97)
  - `BoundForeignKey` has the field `holds_for_sure`: CASCADE or SET NULL mends the key and no trigger of the child
    could come between, or the change is the SET NULL of that very key.
  - `RowEffects::parent_keys` holds a key whose columns the authorizer hides too, with a `parent` of `None`. Its action
    is a program all the same, for which the authorizer is asked, so a refusal of what that writes refuses the
    statement. The key was not there at all.
  - `BoundInsert::is_alone` is also said of a row that can replace others.
- type the columns of queries behind FROM as SQLite does (#96)
  - `BoundSource` has the field `original`, the number of the source that it is a copy of, or its own.
    `Numbering::renew` keeps it.
  - `QueryOrigin::View` has the field `database`, the one whose schema has the view.
  - `BoundCore::Values` has the field `original` too, which says of rows of VALUES what that of a `BoundQuery` says of a
    SELECT, and `Numbering::renew` keeps it. Whoever builds such a core takes a number from the `Numbering` for it.
    `BoundCore::original` gives the number of either, and `BoundSelect::last_core` the query whose number a compound
    has.
  - The `columns` of a `BoundSelect` behind FROM have the names by which the source is read, such as `a:1` for the second
    `a`. They had those of its results.
  - `BoundResultColumn` has the field `is_text_with_numbers`, whether a value of the column can be a number though its
    affinity is TEXT. The column that a FULL JOIN with USING shares is such a one, and so is one that reads it. A column
    of `excluded` and one of a row that RETURNING gives count as such ones too, as in SQLite.
- let what an authorizer is asked about grow without breaking it (#100)
  - `Action` and `Access` are `#[non_exhaustive]`: a `match` over an `Action` needs an arm for the rest, and an `Access`
    is made by the new `Access::new`.
- tell what a planner asks of the queries in a change (#103)
  - `AssignedValue` has the variant `OfRow`, the query that an UPDATE assigns to a list of columns in parentheses, also to
    a list of one column. `Given` held it.
  - `BoundCommonTable` has the field `is_of_change`, whether its WITH stands in front of an INSERT, an UPDATE, or a
    DELETE. What ON CONFLICT and RETURNING read of such a table is no part of its `use_count` any more, since SQLite
    writes a copy of these for each place that asks for them. `BoundUpsertUpdate` and `BoundReturning` have it in the
    field `common_tables`, a list of `CommonTableUses`, for one copy.
  - `BoundQuery` has the field `gives_other_rows`, whether it can give other rows each time that it runs in one statement.
    Whoever builds one sets it to `false` for a query that names no row around it.
  - `BoundInsert` has the field `is_in_order`, whether its values stand in the order of the columns of the table.
- tell when a change reads a common table and gathers its rows (#104)
  - `BoundView` has the field `rows`, a `BoundViewRows`, in place of `query`, which stands in there. Beside it stand the
    `common_tables`, a list of `CommonTableUses`: what the WHERE of the statement reads over these rows, which is no
    part of a `use_count` any more. SQLite counts these reads only once it wrote the query.
  - The assignments of a `BoundUpdate` and of a `BoundUpsertUpdate` have each field once, with the last value that the
    statement gives it, and without those that give nothing a value. They held every value that was written. Only beside
    a FROM, for a stored table and for a view, they still do. Those of a virtual table stand in the order of its columns
    there, behind that of the key.
- tell a planner what functions over windows need (#109)
  - `BoundQuery` has the fields `ends_values`, whether it is the last row of rows of VALUES that are queries of their
    own, and `is_copy`, whether SQLite copied it behind an alias. `Numbering::renew` sets that one.
  - `BoundWindowCall` has the field `is_from_alias`, whether it came into a term of ORDER BY with the alias of a result.
  - `BoundAggregate` has the field `keeps_asked_subtype` and `OrderedValue::Expression` the fields `expression` and
    `copied`, for a planner that moves them. `prepare` gives `false` and `None`.
  - `BoundIn` has the field `set_types`, what the set brings to the comparison for each value of the operand.
  - The parts of a `BoundWindowCall` come in the order of SQLite: the arguments, the ORDER BY, the PARTITION BY, and the
    FILTER. The FILTER came before the window, and the PARTITION BY before the ORDER BY.
  - The queries in a window behind WINDOW keep the `original` of the first use for each call that names the window, also
    where a name in it means a result in ORDER BY and a column elsewhere. So do its sources, and a common table that is
    declared in the window has the same `CommonTableId` for each call, with all of their reads in its `use_count`.
  - The `use_count` of a `BoundCommonTable` has the reads of each window behind WINDOW itself beside those of the calls
    with it, also those in what the window takes from another one. SQLite looks for the tables in the window once, and
    copies it for each call.

### Features

- complete what a planner asks of constants and triggers (#61)
  - `BoundExpression::conjuncts` gives what the ANDs of a condition join, and `is_of_outer_join` answers whether an
    expression is written in the ON of a LEFT, RIGHT, or FULL JOIN.
  - `keeps_left` and `keeps_right` say which rows without a match a join gives, and `last_right` and `may_lack_row`
    which sources of a FROM clause its joins may leave without a row.
- prepare the SQL that a virtual table runs (#41)
- list the pragmas that read the schema (#52)
  - `SchemaPragma::ALL` lists them, and each has its `name`.
- answer what a planner asks of a change and of a folded number (#50)
  - `BoundExpression::likeness_by` compares two expressions as `likeness` does, by a rule of the caller that can answer
    for a pair of parts with a `Likeness`.
  - `BoundTable::column` gives a column of a table as an expression over a row, with its type and its collation.
- prepare a statement that runs within another one (#49)
  - `SchemaRows` collects the rows of a schema table that a program reads, and refuses more than the database can hold.
  - `SchemaHeader::empty` is the header of a database without a page.
  - `DatabaseSchema::opened` gives the `OpenDatabase` that the schema is of.
- check the rows of a database against its schema (#72)
  - `find_checked_relations` and `find_checked_children` give the tables, with their constraints, that
    `PRAGMA integrity_check` and `PRAGMA foreign_key_check` go over, by the database and the table that these name.
  - `child_fields` says where the columns of a foreign key stand in a row of the child.
- complete what a planner asks of a statement (#32)
  - The statement VACUUM holds the trees and the rows that the new database gets, and the tables to copy, in the order of
    SQLite.
- answer what a planner asks of groups, entries, and statistics (#44)
  - `SchemaRow::is_kind` answers whether a row stands for a table, an index, a view, or a trigger, and `kind_word` gives
    the word that the column `type` holds for each.
  - `Index::entry_terms` gives what an entry holds, and `SortOrder::has_nulls_apart` says whether the nulls stand on the
    other side than the direction puts them on.
  - `BoundExpression::collated`, which puts a COLLATE around an expression, and `is_collated`, whether one stands there,
    are public, and `without_collations` gives what stands behind every COLLATE around one.
- plan by the samples of sqlite_stat4 (#68)
  - `DatabaseSchema::statistics_queries` gives the statements that read what ANALYZE left, one for each of
    `sqlite_stat1` and `sqlite_stat4` that is there.
- let a module declare its table by SQL (#69)
  - `Environment::read_declaration` reads the CREATE TABLE by which a module declares its table, with the messages of
    SQLite, for the method of that name of a `SqlCompiler` of `sqlite_vm`.
  - A column that a module declares NOT NULL is one in its `Table`, so `table_info` shows it, and `IS NULL` of it is 0.
  - A key that a module declares beside the rowid has an index in its `Table`, and `table_info` and `index_list` show it.
    One in place of the rowid keeps its collations and its directions. INDEXED BY takes the index of either.
  - `IndexValue::column` gives the column that a term of an index is.
- tell the collations and the names that SQLite has itself (#74)
  - `BuiltInCollations::ALL` lists the collations of SQLite, each with its name.
  - `is_internal_name` answers whether a name is one that SQLite keeps for itself.
- tell which columns an index rests on (#77)
  - `Table::is_indexed` answers whether the key or the WHERE of an index would be wrong behind a write over a value of a
    column in place, as SQLite decides it for a blob that is opened to be written.
- type the columns of queries behind FROM as SQLite does (#96)
  - `BoundSelect::result_type` gives the type that a query brings to a comparison, and
    `BoundExpression::collation_for_compound` the collation by which a compound compares its rows.
  - `BoundSelect::of_core` is public and builds a query with nothing behind it. `BoundSource::new` builds a source that
    nothing is joined to, and `Table::of_columns`, which is public too, a table without constraints and indexes.
  - `numbered_column` is public and gives the name of a column that has none, such as `column1`.
- tell what a planner asks of the queries in a change (#103)
  - `BoundRowProgram::descent` goes through all that stands in the condition and in the steps of a trigger.
  - `BoundSelect::last_result`, which gives the result that the type of a subquery is of, `BoundAssignment::expression`,
    which gives what an assignment assigns, and `BoundCore::nothing`, a query without a row, are public.
- tell the fields that find a row (#105)
  - `Table::key_fields` gives the rowid, or the columns of the key of a table WITHOUT ROWID.
- tell a planner what functions over windows need (#109)
  - `BoundWindow::is_same` answers whether calls over two windows go through the rows together, as in SQLite.
  - `BoundExpression::rewrite_outside_queries` rewrites the parts of an expression, but none within its queries.
  - `BoundFrame::try_map_distances` maps the distances of a frame, that of the start before that of the end.
  - `BoundQuery::of_sources` builds a query over sources with nothing else in it.
  - `merges_queries` answers whether SQLite merges the queries of a compound or writes one behind the other.
    `limit_to_one` gives the LIMIT of a query that is read for one row, and `is_exactly_one` whether a LIMIT is 1.
  - `BoundCore::collated_result` gives the result by which a query of a compound says how a column compares.
  - `BoundExpression::literal_integer` gives the integer that an expression is, and `integer_with_literal` the literal
    in it too.

### Fixes

- tell a planner what functions over windows need (#109)
  - Of the faults that SQLite finds only as it writes the queries of a compound, that of the first query is reported. It
    was that of the last one. A compound that SQLite merges, as for UNION, asks for the collations of its columns before
    that, and of several that are not there names the last. One behind LIMIT 1 is not merged, so it asks for none. The
    ORDER BY of a compound behind EXISTS asks for none either, since nobody needs it.
  - A call with OVER in GROUP BY goes before such a fault in the sources, the results, and the WHERE of its query:
    `SELECT b = b COLLATE nope, row_number() OVER () FROM t GROUP BY 2` is `misuse of window function row_number()`.
    An aggregate of a query further out keeps its fault, which goes before that.
  - Of several faults in the clauses of one query, the one is reported that SQLite shows. A collation that is not there
    and that rows are found, told apart, or ordered by goes before a fault in LIMIT, and that before those in the
    aggregates, HAVING, and the results. In a query with windows, DISTINCT and ORDER BY go before the operands of the
    calls, then WHERE, GROUP BY, the sources, and HAVING, and only then LIMIT.
  - Of several collations in GROUP BY, in ORDER BY, in the terms of a window, or behind DISTINCT that are not there, the
    last one is named.
  - CREATE TABLE AS names a collation of its columns that is not there before one within its query, but behind one that
    a query behind FROM lacks for its own columns.
  - A common table that reads itself behind a UNION asks for the collation of every column, also of one that its ORDER
    BY names. So `SELECT n COLLATE nope FROM k ORDER BY 1 COLLATE binary` is refused there. It was taken.
  - A compound behind WINDOW that a COLLATE orders sorts its rows outside, as anywhere else. SQLite loses rows there.
  - A column of a query behind the FROM of a query with windows compares by the type and the collation of the column that
    it names in a query around it, as in `SELECT (SELECT max(s.b = 'A') OVER () FROM (SELECT o.y AS b) AS s) FROM
    (SELECT 'a' COLLATE nocase AS y) AS o`. It compared by none, as SQLite does without the window.
- hold the query of an UPDATE with a FROM clause to the limit on columns (#105)
  - SQLite computes such an UPDATE by a query with the key of the row and a value for each assigned column. Where these
    are more than `Limit::Columns` allows, 2000 by default, the statement is `too many columns in result set`. It was
    taken. The key is one column, those of the PRIMARY KEY for a table WITHOUT ROWID, and every column of a view. For a
    virtual table all columns count, and two for its key.
  - ALTER TABLE counts one value for each column of a list such as `(a, b) = (SELECT …)` in a trigger, as SQLite does. It
    counted one for the whole list, and took a trigger with more than the limit.
- name the aggregate in a term of GROUP BY with a COLLATE that a result has too (#105)
  - `SELECT count(*) COLLATE nocase FROM t GROUP BY count(*) COLLATE nocase` is `misuse of aggregate: count()`, as in
    SQLite, which finds that behind all names. It was `aggregate functions are not allowed in the GROUP BY clause`, also
    where a name in WHERE is not there.
- count the fault of an aggregate wherever it stands (#105)
  - SQLite computes the aggregates of a query before its expressions, so `SELECT 0 AND (group_concat(DISTINCT a, b), 1) +
    1 FROM t` is `DISTINCT aggregates must have exactly one argument`. It was taken where the value that nobody needs had
    another fault too, and where the aggregate belongs to a query further out, as in `SELECT (SELECT 1 OR sum((t.a, 1)))
    FROM t`.
- tell when a change reads a common table and gathers its rows (#104)
  - `BoundJoinedRows::is_aggregate` goes by the assigned values alone. An aggregate that a query in WHERE names and
    nobody computes counted too, as in `UPDATE t SET b = u.z FROM u WHERE x = a AND (SELECT max(u.z) NOT IN ())`, which
    changes every row that matches.
  - Nobody looks at a value that a later assignment to the same column of a virtual table replaces beside a FROM, so
    `UPDATE f SET a = nosuch, a = 'x' FROM u` is taken, as in SQLite. It was `no such column: nosuch`.
  - Without a FROM the names in such a value still count, in every table, but no fault that SQLite finds only as it
    writes the value: `UPDATE t SET b = (1, 2), b = 1` is taken. It was `row value misused`. The authorizer hears of no
    query in there any more. Several rows of VALUES are the exception, since SQLite writes them while it parses, so
    `UPDATE t SET b = (VALUES (1), ((1, 2))), b = 1` is still `row value misused`.
  - An UPDATE with a FROM clause whose query the authorizer ignores changes no row, also with an aggregate among its
    values, for which a virtual table got a new row. A fault that SQLite finds only as it writes the query, such as
    `row value misused`, refuses it no more.
- tell what a planner asks of the queries in a change (#103)
  - A query in `x IN ()` or in an AND that is always false counts for nothing, as in SQLite, so no table is looked up in
    there: `SELECT (SELECT 1 FROM lost) IN (), gone` is `no such column: gone`, and
    `SELECT 1 FROM t WINDOW w AS (ORDER BY 0 AND (SELECT 1 FROM lost))` is taken. Both were `no such table: lost`.
  - An UPDATE with RETURNING of a view whose own trigger changes the view once more is taken, since RETURNING counts as a
    trigger there too. It was refused with `cannot modify v because it is a view` where no other trigger waits for that
    second change.
  - The queries in the WHERE of an UPDATE or a DELETE of a view have the `original` of the first copy that SQLite makes of
    that condition. Each copy had numbers of its own.
- know the functions that SQLite has for itself alone (#87)
  - ALTER TABLE ADD COLUMN refuses a column whose CHECK or value calls one, such as `sqlite_fail` or `affinity`, with
    `error in table t after add column: no such function: sqlite_fail`. It took a generated column of that kind, and for
    a CHECK it said `unknown function: sqlite_fail()`. A function that is not there at all may still come later.
  - Every rename, DROP COLUMN, and ADD COLUMN refuses a schema that holds a call of one already, in any table of the
    database or of the temporary one, as in SQLite: `error in table t after rename: no such function: affinity`.
  - A call of one with another number of arguments is `wrong number of arguments to function sqlite_fail()`, and with OVER
    `sqlite_fail() may not be used as a window function`. Both were `no such function: sqlite_fail`.
  - In a row of VALUES behind the first one a constant call of one is `unknown function: affinity()`, and it is taken
    where SQLite does not compute it, as in `VALUES (1), (1 OR affinity(1))`.
  - The authorizer is asked for such a call before it is refused.
- count a table without a CREATE as one of the main database (#94)
  - `PreparedStatement::databases` names the main database for a statement that reads a virtual table by the name of its
    module, so that it is prepared anew once a table of the schema takes that name. It named no database for it.
- bind common tables that read themselves as SQLite does (#96)
  - All queries of such a table read the same tables of a WITH that stands in it, as in
    `WITH c(x) AS (WITH d(y) AS (SELECT 1) SELECT y FROM d UNION ALL SELECT x + y FROM c, d) SELECT x FROM c`. So
    `PreparedStatement::common_tables` has `d` once, with a `use_count` of 2. It had two of them with one use each.
  - Where the authorizer answers `Ignore` to `Action::Recurse`, the query of the table has a LIMIT of 0, so that it
    gives no row. It was bound as if the answer had been `Allow`. What SQLite finds wrong only as it writes a query, such
    as an aggregate in such a table or a hexadecimal number that is too big, is no fault in one that is ignored, whether
    it reads itself or not.
  - A window or an aggregate in the queries that read their own table is named before any other fault that SQLite finds
    only as it writes them.
  - The queries that read their own table do not count it as a query around them, as those before them do. So views that
    each read the one before in such a query nest until `TreeTooDeep`, the smallest ones 777 deep. The 500th was refused
    with `VIEWs and/or subqueries nested too deep`.
- keep a temporary trigger behind the DETACH of the database of its table (#81)
  - It keeps its name, never runs, and goes with DROP TRIGGER, as in SQLite. The name was free before, DROP TRIGGER said
    `no such trigger`, and a database attached again under the old name set the trigger off.
  - `Catalog::replace` has such a trigger look for its table again. Behind an own CREATE or DROP, and for the first read
    of an attached database, call the new `Catalog::replace_after_own_change`, which leaves it as it is.
  - `PreparedStatement::databases` names the temporary database too where the statement sets off a trigger of it, so that
    no program runs a trigger from a schema that is out of date.
- take a RETURNING in a trigger that IF NOT EXISTS finds there (#81)
  - `CREATE TRIGGER IF NOT EXISTS` over a trigger that exists does nothing, whatever RETURNING its statements have, as in
    SQLite. For a new trigger it is refused as before, with `cannot use RETURNING in a trigger`.
- type the columns of queries behind FROM as SQLite does (#96)
  - A query behind FROM within an expression, over a column of another query behind the FROM around it, has no type yet
    for that column, as in `SELECT (SELECT y FROM (SELECT o.b AS y)) FROM (SELECT b FROM t) AS o`. It had the affinity
    and the collation of `b`. The columns of a view keep theirs.
  - A column of a recursive common table that is the shared column of a FULL JOIN with this table goes by the affinity
    that the column of the table has by then. It went by the one that the first queries give.
  - A compound that a query around it orders, because of a COLLATE, sorts a column of a query behind FROM by `BINARY`
    where its term has no COLLATE, as in `SELECT x, y FROM (SELECT n AS x, k AS y FROM t) UNION SELECT 'B', 'z' ORDER BY
    1, 2 COLLATE nocase`. It sorted by the collation of `n`, which counts only for a column of a table or of a view.
  - An operator with a COLLATE in one operand compares by that of an alias before it, as in
    `SELECT a COLLATE nocase AS x FROM t WHERE (x || ('' COLLATE rtrim)) = 'A'`, which compares by `nocase`. It compared
    by `rtrim`. Without a COLLATE that is written in it, the operator still compares by `BINARY`.
  - A compound that a query around it orders, because of a COLLATE, brings the affinity of its column to a comparison,
    as in `5 = (SELECT b FROM t UNION SELECT 'x' ORDER BY 1 COLLATE nocase)`. It brought that of its last query.
  - A COLLATE behind the first value of a row is none for a compound, as in
    `SELECT (b, a COLLATE rtrim) = (2, 3) FROM p UNION SELECT b COLLATE nocase FROM q`, which compares by `BINARY` where
    `b` has a collation of its own, and by `nocase` with a constant in its place. It compared by `rtrim`.
  - The authorizer hears of no cause for a query within a query behind FROM that has no name, such as the queries of a
    compound there or those in its expressions. It heard the view or the common table around, but for the first one.
  - The LIMIT and the OFFSET of a compound that a query around it orders, because of a COLLATE, do not read the common
    tables of its WITH, but those of a WITH around it, as in `WITH c AS (SELECT 1) SELECT a FROM t UNION SELECT 9 ORDER
    BY 1 COLLATE nocase LIMIT (SELECT count(*) FROM c)`, which is `no such table: c`. They read the ones of its own, and
    still do in a trigger and within ON, as in SQLite.
  - A view of such a compound is refused only where its rows are read, or where the statement around it has a compound
    that compares rows. A pragma that lists its columns and an INSERT of a single row take it, as in SQLite.
  - Behind a view in FROM that the settings prohibit, or that has a fault in its LIMIT of this kind, the next sources of
    the clause are looked up too, and the last fault is the one named: `SELECT * FROM v, missing` is
    `no such table: missing`. It named the fault of the view.
- complete what a planner asks of constants and triggers (#61)
  - An aggregate in a WHERE, in the ON of an inner join, in an ORDER BY beside no window, or behind an alias is taken
    where a constant decides the AND or the OR around it, as in SQLite, which never computes it there:
    `SELECT max(b) FROM t WHERE a OR (0 AND count(*))`. It was refused with `misuse of aggregate: count()`. Where it is
    refused, the message names it as the statement writes it, as in `COUNT()`, and a collation that is not there goes
    before.
  - A number with separators decides no AND and no OR, as in SQLite, so that `SELECT 1_0 OR (1, 2)` is
    `row value misused`. Nor does a number in the ON of a LEFT, RIGHT, or FULL JOIN, as in `t LEFT JOIN u ON 1 OR (1, 2)`,
    or in the arguments of a function that is joined so.
  - An alias that is the whole ON of a join may name a source to its right, as in SQLite:
    `SELECT v.p AS n FROM t LEFT JOIN u ON n LEFT JOIN v`. It was `ON clause references tables to its right`.
- follow SQLite in calls with OVER and odd names (#55)
  - Where no function of the name fits a call with OVER, the message follows the one that SQLite comes to first.
  - A CAST to a type in quotes takes its affinity from what stands in the quotes: `CAST(x AS "x" int)` is NUMERIC. It
    was INTEGER.
  - ALTER TABLE gives an index like `sqlite_autoindexfoo` its new name too, counts and cuts a damaged name as SQLite
    does, and leaves a row of the schema without a type alone.
- find a shadow table whose suffix holds an underscore (#52)
  - A table `v_node_map` belongs to a virtual table `v` whose module keeps something under `node_map`. So `table_list`
    calls it a shadow table, and defensive mode keeps it from every statement, as in SQLite. Only what stands behind the
    last underscore counted.
  - Defensive mode takes DROP TABLE and ALTER TABLE of a virtual table under such a name.
  - `table_list` goes through many tables beside many virtual tables without the product of the two.
- answer what a planner asks of a change and of a folded number (#50)
  - An UPDATE with a FROM clause reports `table.*` in RETURNING, a foreign key that cannot be bound, and a DEFAULT that
    REPLACE needs and that cannot be computed before a fault in FROM, in a value, or in WHERE, as SQLite does. It
    reported the fault of the query.
  - Of several such DEFAULTs, an INSERT and an UPDATE report that of the last column, as SQLite does, and an INSERT does
    so before that of a column it leaves out. They reported the first.
- answer what a planner asks of groups, entries, and statistics (#44)
  - `x IS true COLLATE nocase` and `x IS true` are two different expressions for `likeness`, as in SQLite.
  - A compound with UNION, INTERSECT, or EXCEPT has the column names and the declared types of SQLite, and asks the
    authorizer as often, also where a COLLATE stands inside of a term of its ORDER BY, as in
    `ORDER BY (a COLLATE nocase) || 'x'`. A name that comes twice was left as it is.
  - A COLLATE around a term of ORDER BY or GROUP BY that is a result counts to the height of the expression, and so do
    the names that SQLite writes for a column behind a `*` over several sources. So `TreeTooDeep` comes at the same
    `Limit::ExpressionDepth` as in SQLite, as for `SELECT -a FROM t GROUP BY 1 COLLATE nocase` with a limit of 2.
  - `COLLATE ""` around a term of ORDER BY or GROUP BY that is the number of a result, or around its alias in ORDER BY,
    is taken and changes nothing, as in SQLite. It was refused with `no such collation sequence: `.
  - ANALYZE and REINDEX have the tables of a database in the order in which SQLite goes through them, that of its hash
    table, and ask the authorizer in it. They came in the order of the schema.
- prepare a statement that runs within another one (#49)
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
- find the last fault behind a call as SQLite does (#75)
  - Behind a fault, the ORDER BY and the FILTER of a function over several rows are looked at too, each on its own, and
    no aggregate stands in the arguments of another one there either. So the message is the one that SQLite shows:
    `SELECT abs(x) + sum(a) FILTER (WHERE y) FROM t` is `no such column: y`. It was `no such column: x`.
  - Behind a fault, a query in an expression is looked at up to its first expression alone, which is mostly its first
    result. So `SELECT abs(x) + (SELECT a, y FROM t) FROM t` is `no such column: x`. It was `no such column: y`. In an
    UPDATE or a DELETE only its tables are looked up, and no star, no join, and no WITH counts.
  - Behind a fault, nothing is looked at any more once `x IN (1)`, with a constant alone in its parentheses, was.
  - A fault in the arguments of a function that the authorizer ignores is none behind another fault either.
  - `row value misused` goes before a fault in a name on either side of a comparison, also where a star tells how many
    columns a query has, as in `SELECT (SELECT * FROM t) = x`.
  - Rows behind IN are a query in an UPDATE or a DELETE too, so that a missing table goes before a missing column there.
    Of two missing tables the one in the last row is reported. Within a query, `(x IN a) IN b` reports a missing `a`
    before a missing `b`.
  - What is wrong with the values in constant rows of VALUES, such as `row value misused`, goes before any other fault
    of the statement, also in an UPDATE, a DELETE, an INSERT, and an ATTACH, since SQLite computes such rows while it
    parses. So it is reported too where nothing needs the rows, as in
    `SELECT 0 AND (VALUES (1), ((1, 1) = (1, 2, 3)))`, which was taken. Of several such faults the first row decides.
  - In `(abs(x) IS b) + abs(y)`, where neither x nor y is there and b is a column, x is reported. It was y.
  - ALTER TABLE looks at the WHERE, each ON, and the ON CONFLICT of a step in a trigger as at expressions of their own.
    Only the values of an UPDATE stand in a query.
- fold tests for NULL and check rows of VALUES as SQLite does (#23)
  - In a WHERE, `x IS NULL` of a column that is never NULL is a 0 and reads no row of a query around it.
  - `VALUES (1), ((1, 1) = (1, 2, 3) OR 2)` is taken, since nothing needs the comparison that is wrong. Where the
    row itself needs it, the statement is refused even if nobody needs the row, as in
    `1 OR (VALUES (1), ((1, 1) = (1, 2, 3)))`.
  - `MAXIMUM_SIZE` is the limit that `TooLarge` names.
  - `BoundExpression::without_marks` gives an expression without COLLATE and without `likely` and its kin.

## 0.1.0

### Features

- add the package rattlebell__sqlite_schema (#19)
