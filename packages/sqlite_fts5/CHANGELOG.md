# Changelog

What changed for a user of `rattlebell__sqlite_fts5` in each release, the newest first.

## 0.2.0

### Breaking changes

- build on `rattlebell__sqlite_format` 0.3.0, `rattlebell__sqlite_functions` 0.4.0, and `rattlebell__sqlite_vm` 0.4.0
  (#137, #143, #162)
  - The module, the functions, and the values are those of these versions. A program that names one of the three packages
    itself raises it along, and changes nothing else for this package.

### Features

- prove numbers, position lists, the structure record, and the totals (#180)

### Fixes

- take a virtual table in the place of a shadow table as SQLite does (#119)
  - A file that somebody wrote to can have one. `DROP TABLE` left it behind, and `ALTER TABLE … RENAME`, `'rebuild'`,
    and `'delete-all'` failed over it. It is dropped, renamed, and emptied with its owner now.
  - A rename leaves a table of the user alone that has the name of a shadow table which this very table does not keep,
    such as `_content` with a content table of its own or `_docsize` with `columnsize=0`.
- count the rows of a shadow table as SQLite does (#118)
  - `'integrity-check'` counts the rows of `_content` and `_docsize` by `count(*)`. In a table without a row it failed
    over a `_docsize` that has no column `id`, which SQLite calls sound.

## 0.1.0

### Features

- add the package rattlebell__sqlite_fts5 (#46, #48, #56, #58)
