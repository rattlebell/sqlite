# Changelog

What changed for a user of `rattlebell__sqlite_btree` in each release, the newest first.

## 0.1.1

### Fixes

- lay out pages as sqlite does when it replaces and fills (#27)
  - An entry that is replaced takes its overflow pages before those of the old one become free, or is written over it
    where both are equally long. No page is joined with its neighbours for a shorter entry before the next delete.
  - The new `Btree::expect_ascending_keys` leaves the pages of an index full whose keys come in its order, as those of
    `CREATE INDEX` do.
  - Free pages are used again in the order of SQLite, so the same changes leave the same roots.

## 0.1.0

### Features

- add the package rattlebell__sqlite_btree (#5)
