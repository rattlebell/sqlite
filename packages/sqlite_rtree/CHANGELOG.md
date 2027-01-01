# Changelog

What changed for a user of `rattlebell__sqlite_rtree` in each release, the newest first.

## 0.2.0

### Breaking changes

- build on `rattlebell__sqlite_format` 0.3.0, `rattlebell__sqlite_functions` 0.4.0, `rattlebell__sqlite_syntax` 0.3.0,
  and `rattlebell__sqlite_vm` 0.4.0 (#137, #143, #162)
  - The `FunctionRegistry`, the `Module`, and a `Value` are those of these versions. A program that names one of the four
    packages itself raises it along, and changes nothing else for this package.

### Features

- prove which coordinates a search reads (#155)
- prove that a split loses no cell (#154)
- prove the blobs and the texts of polygons (#153)
- prove the nodes of a tree (#152)

### Fixes

- take and refuse the same new names of a table as SQLite (#119)
  - A table such as `a_rowid` can become `a`, which gives a shadow table its old name. It was `SQL logic error`. `a_node`
    cannot, since `_node` is renamed first, and was renamed all the same.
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
