# Changelog

What changed for a user of `rattlebell__sqlite_planner` in each release, the newest first.

## 0.1.0

### Features

- add the package rattlebell__sqlite_planner (#25)
- compile the SQL that runs within a statement (#46)
  - add `NestedSqlCompiler`, the `SqlCompiler` of a connection, which keeps the program of each text
  - add `read_schema` and `is_catalog_outdated`, which read the schema of a database by programs of the machine
  - plan `PRAGMA page_size` without a value as a program, whose column `StatementPlan::fixed_columns` names
