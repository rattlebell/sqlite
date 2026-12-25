# Changelog

What changed for a user of `rattlebell__sqlite_btree` in each release, the newest first.

## 0.2.0

### Breaking changes

- build on `rattlebell__sqlite_pager` 0.2.0 (#52)
  - `Btree::open` takes a `Pager` of this version.

### Features

- tell the page size of an empty database (#39)
  - `Btree::geometry` gives the size of the pages, while a database is empty the one it gets with the first write.

### Fixes

- tell the page size of an empty database (#39)
  - `Btree::begin_write` keeps the transaction that reads where the first page of an empty database cannot be made. It
    ended that after a failure of the file system, and answered a failure of the way back in place of the first one.
- lay out pages as sqlite does when it replaces and fills (#27)
  - An entry that is replaced takes its overflow pages before those of the old one become free, or is written over it
    where both are equally long. No page is joined with its neighbours for a shorter entry before the next delete.
  - The new `Btree::expect_ascending_keys` leaves the pages of an index full whose keys come in its order, as those of
    `CREATE INDEX` do.
  - Free pages are used again in the order of SQLite, so the same changes leave the same roots.

## 0.1.0

### Features

- add the package rattlebell__sqlite_btree (#5)
