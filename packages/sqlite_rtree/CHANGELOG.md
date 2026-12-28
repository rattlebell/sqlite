# Changelog

What changed for a user of `rattlebell__sqlite_rtree` in each release, the newest first.

## 0.1.1

### Fixes

- take and refuse the same new names of a table as SQLite (#119)
  - A table such as `a_rowid` can become `a`, which gives a shadow table its old name. It was `SQL logic error`. `a_node`
    cannot, since `_node` is renamed first, and was renamed all the same. The package builds on `rattlebell__sqlite_vm`
    0.3.1 for it.
- check and write the shadow tables as SQLite does (#118)
  - `rtreecheck` counts the rows of `_rowid` and `_parent` by `count(*)`. It failed where one of the two has no key
    column, and tells now what is wrong with the tree.
  - `PRAGMA integrity_check` takes the dimensions of a table from the columns of `_rowid`, as `rtreecheck` does. A table
    whose `_rowid` has a column too many was sound for it.
  - A table without auxiliary columns is refused as it is connected where a shadow table has a column too many. One with
    auxiliary columns is refused for `_node` and `_parent` only, where SQLite connects it and leaves the rows of
    `_parent` out.

## 0.1.0

### Features

- add the package rattlebell__sqlite_rtree (#65)
- add geopoly (#70)
  - `modules` gives the module `geopoly`, and `register` adds the functions over polygons.
