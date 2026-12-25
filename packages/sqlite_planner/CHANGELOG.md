# Changelog

What changed for a user of `rattlebell__sqlite_planner` in each release, the newest first.

## 0.1.0

### Features

- add the package rattlebell__sqlite_planner (#25)
- plan by the samples of sqlite_stat4 (#68)
- check the rows of a database against its schema (#64)
  - `plan_integrity_check` and `plan_foreign_key_check` give the programs of `PRAGMA integrity_check`, `quick_check`, and
    `foreign_key_check`.
  - A program names the table and the kind of each change of a row for the update hook of the machine.
