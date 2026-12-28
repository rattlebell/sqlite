# Changelog

What changed for a user of `rattlebell__sqlite_fts5` in each release, the newest first.

## 0.1.1

### Fixes

- count the rows of a shadow table as SQLite does (#118)
  - `'integrity-check'` counts the rows of `_content` and `_docsize` by `count(*)`. In a table without a row it failed
    over a `_docsize` that has no column `id`, which SQLite calls sound.

## 0.1.0

### Features

- add the package rattlebell__sqlite_fts5 (#46, #48, #56, #58)
