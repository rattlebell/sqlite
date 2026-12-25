# Changelog

What changed for a user of `rattlebell__sqlite_planner` in each release, the newest first.

## 0.1.0

### Features

- add the package rattlebell__sqlite_planner (#25)
- tell the page size of a database within a statement (#52)
  - plan `PRAGMA page_size` without a value as a program
  - name its column in `StatementPlan::fixed_columns`, which takes the place of `explain_columns`
