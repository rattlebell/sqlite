# Changelog

What changed for a user of `rattlebell__sqlite_btree` in each release, the newest first.

## 0.3.0

### Breaking changes

- build on `rattlebell__sqlite_format` 0.3.0 and `rattlebell__sqlite_pager` 0.3.0 (#137, #143, #162)
  - `Btree::open` takes a `Pager` of this version. A program that names one of the two packages itself raises it along,
    and changes nothing else for this package.

### Features

- prove what an edit of a page changes (#178)
  - A cell of fewer than 4 bytes, which no page can hold, is an error there, where it was stored or panicked. No call of
    a `Btree` makes one.
- prove how cells are spread over sibling pages (#175)
  - A divider that no page has room for is an error there, where it was put on a page that it does not fit. No call of a
    `Btree` makes one.
- read a payload from its start as far as it is needed (#111)
  - `Btree::payload_start` gives a `PayloadStart`: the bytes that stand beside the entry, and the length of the whole.
    `Btree::extend_payload` reads on, page by page.

### Fixes

- refuse an edit that leaves a damaged page without a sound header (#162)
  - Where the new header would state more than the page has room for, the edit is an error. It wrote a header that no
    reader takes.

## 0.2.0

### Breaking changes

- build on `rattlebell__sqlite_pager` 0.2.0 (#52)
  - `Btree::open` takes a `Pager` of this version.
- let the caller end a call that reads or frees a whole tree (#60)
  - `Btree::clear_tree`, `drop_tree`, `count_entries`, and `check_integrity` take `goes_on: &mut dyn FnMut() -> bool` as
    their last argument and ask it with every hundredth page. Its `false` is the new
    `BtreeError::Interrupted`. A caller that never ends them passes `&mut || true`.
- check the rows of a database against its schema (#72)
  - `Btree::check_integrity` takes an `IntegrityScope`, what it checks beside the trees, and gives an `IntegrityReport`:
    the faults, and how many entries each tree has. `IntegrityScope::Database` checks what it did before.
- leave the encoding open until the first table (#81)
  - The first page of a database names no encoding any more. Whoever makes the first table writes the new
    `CallerFields::encoding` by `Btree::update_caller_fields`, with the schema format. The new `Btree::encoding` gives
    that of the texts: the one that the header names, and until then the one of `new_database`.

### Features

- give a connection the pages past the trees (#60)
  - `Btree::convert_to`, `checkpoint`, and `set_waiting` pass to the pager. `convert_to` also gives an empty database
    its first page where the mode needs it.
  - `Btree::copy_pages` puts the pages of another database in place of its own, in steps, for a backup.
  - `Btree::new_database` and `change_new_database` read and change what an empty database becomes.
  - `Btree::read_page` gives the bytes of a page as the transaction sees them.
  - `Btree::overwrite_payload` writes over a part of a row where it stands.
  - `Btree::set_secure_delete` has zeros take the place of what is deleted, with the new `SecureDelete`.
- tell the page size of an empty database (#39)
  - `Btree::geometry` gives the size of the pages, while a database is empty the one it gets with the first write.
- tell how much work a question of a long walk stands for (#71)
  - `PAGES_PER_QUESTION` is the number of pages between two calls of `goes_on`.
- give the memory of a cache back (#74)
  - `Btree::release_cache` drops every page that the file has as it is.
- tell whether a change would find something to do (#93)
  - `Btree::has_entries` answers it for `clear_tree`, and `Btree::can_vacuum` for `incremental_vacuum`.
- tell the auto-vacuum of an empty database (#94)
  - `Btree::auto_vacuum` gives the mode of the header, while a database is empty the one it gets with the first write.
- give up a lock that was kept without another transaction (#99)
  - `Btree::release_lock` passes to the pager.

### Fixes

- read and write a part of a row by its own pages (#77)
  - A cursor knows the overflow pages that it came by, so `Btree::read_payload` and `Btree::overwrite_payload` go to a
    later part of the same row without those before it. A write looks no more at the pages behind its part, so one there
    that the chain names twice is not found by it.
- tell the page size of an empty database (#39)
  - `Btree::begin_write` keeps the transaction that reads where the first page of an empty database cannot be made. It
    ended that after a failure of the file system, and answered a failure of the way back in place of the first one.
- check the rows of a database against its schema (#72)
  - A search by a key looks at the cells that SQLite looks at, and at the last page first, so that both find the same
    entry in a tree whose keys are out of order.
- lay out pages as sqlite does when it replaces and fills (#27)
  - An entry that is replaced takes its overflow pages before those of the old one become free, or is written over it
    where both are equally long. No page is joined with its neighbours for a shorter entry before the next delete.
  - The new `Btree::expect_ascending_keys` leaves the pages of an index full whose keys come in its order, as those of
    `CREATE INDEX` do.
  - Free pages are used again in the order of SQLite, so the same changes leave the same roots.

## 0.1.0

### Features

- add the package rattlebell__sqlite_btree (#5)
