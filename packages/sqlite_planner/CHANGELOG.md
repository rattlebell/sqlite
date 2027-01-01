# Changelog

What changed for a user of `rattlebell__sqlite_planner` in each release, the newest first.

## 0.2.0

### Breaking changes

- build on `rattlebell__sqlite_format` 0.3.0, `rattlebell__sqlite_functions` 0.4.0, `rattlebell__sqlite_schema` 0.3.0,
  `rattlebell__sqlite_syntax` 0.3.0, and `rattlebell__sqlite_vm` 0.4.0 (#137, #143, #162)
  - It plans a `PreparedStatement` of this `rattlebell__sqlite_schema` and gives a `Program` of this
    `rattlebell__sqlite_vm`. A program that names one of the five packages itself raises it along, and changes nothing
    else for this package.

### Features

- prove that the range of a LIKE or GLOB pattern loses no text (#183)
- put queries behind FROM into the one around them and drop orders nobody sees (#113)
  - A query behind FROM, a view, or a common table is planned as a part of the query around it wherever SQLite does so,
    each query of a UNION ALL too. So a condition on a view searches the indexes of its tables, and MATCH finds the rows
    of an fts5 table through a view.
  - A result that nobody reads is not computed then, and one that is read is computed at each place that names it, so
    `SELECT x = x FROM (SELECT random() AS x FROM t)` gives 0, where it gave 1.
  - A query without an ORDER BY of its own can give its rows in another order than before, as in SQLite.
  - What goes up counts against two limits of SQLite: 200 sources in one FROM, else `TooManySources`, and
    `Limit::ExpressionDepth` for the conditions together, else `ExpressionTooDeep`.
  - An automatic index over a common table holds only the columns that the statement reads, as in SQLite, so that equal
    keys can come in another order than before.
- pass conditions into queries behind FROM and join the table of an EXISTS (#116)
  - A view with GROUP BY, DISTINCT, or UNION, or with a window that has PARTITION BY, searches an index by a condition
    of the query around it.
  - A result of a query behind FROM that nobody reads is not computed, also where the query stays there, and one that is
    read is not computed for a row that a condition around the query leaves out. A value that fails for such a row alone
    ends the statement no more.
  - An EXISTS over one table is a loop of the join, so the table of the EXISTS can come before the others.
  - `a = 5 AND b = a` looks for 5 in `b`, and `SELECT count(*)` over a UNION ALL counts each of its queries by itself.
  - Without ORDER BY the rows can come in another order than before, as in SQLite.
  - The conditions that come together so, and the sum of the counts, count against `Limit::ExpressionDepth`, else
    `ExpressionTooDeep`.

### Fixes

- find by an index every text that fits a LIKE or GLOB pattern (#183)
  - A search of an index by the beginning of a pattern could miss rows in four rare cases: behind an ESCAPE that is a
    single byte past ASCII, by a pattern with bytes that are no UTF-8, by a GLOB in a database of UTF-16BE whose
    beginning ends in several U+007F behind a character from U+E000 on, and over a column of numbers where the
    beginning ends at an escape and the range at a whole number. The first two could give a row that does not fit too.
  - SQLite 3.55.0 has all but the first of these faults, so its rows can differ there.
- judge damaged records as SQLite does in the checks of a database (#111)
  - `PRAGMA integrity_check` and `foreign_key_check` take a column of the reserved types 10 and 11 for NULL, and a
    record whose header states a length of 0 for one without columns. Both were errors.

## 0.1.0

### Features

- add the package rattlebell__sqlite_planner (#25, #30, #35, #36, #45, #54, #63, #64, #72, #73, #78, #82, #90, #101, #102, #106, #110)
- plan by the samples of sqlite_stat4 (#68)
- check the rows of a database against its schema (#72)
  - `plan_integrity_check` and `plan_foreign_key_check` choose how `PRAGMA integrity_check`, `quick_check`, and
    `foreign_key_check` are carried out, each as a plan whose `compile` gives one program, also over several databases.
    `IntegrityCheck::of_pragma` reads the value of the first two.
  - The `value` of `ConnectionTask::Pragma` is the `PragmaValue` of `sqlite_syntax`.
  - A program names the table and the kind of each change of a row for the update hook of the machine.
- tell the size of a table at its last ANALYZE (#74)
  - `Statistics::known_rows` gives how many rows a table had at its last ANALYZE.
- leave every PRAGMA to the connection (#94)
  - `PRAGMA page_size` without a value is a `ConnectionTask::Pragma` as any other, where it was a `Program`. A
    `SqlCompiler` that runs the R-tree has to answer it within a statement, by the instruction `ReadDatabase` of
    `sqlite_vm`.
- end the transaction with a full disk where SQLite does (#97)
  - A program says whether its statement can write several rows and whether a foreign key can break it. So a full disk
    and a value that is too long under one that writes a single row, such as a plain `INSERT`, take the transaction
    around it with them. The transaction went on without the statement.
