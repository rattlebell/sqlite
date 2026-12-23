# @rattlebell/sqlite_pager

The pager under the port of [SQLite](https://sqlite.org) to Rattle: a database file as numbered pages, read through a
cache and changed in transactions with savepoints. It writes the rollback journal of SQLite, recovers from the one a
crash left, and takes the locks of SQLite, so a program with the C library can use the file at the same time. What a
page holds is up to the layers above, but for the database header. Every fault is an `Err`, never a panic, and no error
holds a path or content.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet.

## Example

```rust
use std::sync::Arc;

use rattlebell__sqlite_format::{AutoVacuum, NewDatabase, PageGeometry, PageNumber, PageSize, TextEncoding};
use rattlebell__sqlite_pager::{Pager, PagerError, PagerOptions, PagerSettings, WriteIntent};
use rattlebell__sqlite_vfs::{MemoryVfs, OpenMode};

fn add_page(pager: &mut Pager, bytes: &[u8]) -> Result<PageNumber, PagerError> {
    pager.begin_write(WriteIntent::Reserved)?;
    let page = pager.append_page()?;
    pager.write(page)?[..bytes.len()].copy_from_slice(bytes);
    pager.commit()?;
    pager.end_read()?;
    Ok(page)
}

let options = PagerOptions { access: OpenMode::ReadWriteCreate, settings: PagerSettings::default() };
let mut pager = Pager::open(Arc::new(MemoryVfs::new(1, 0)), "notes", options).unwrap();

let geometry = PageGeometry::new(PageSize::new(4096).unwrap(), 0).unwrap();
let database = NewDatabase { geometry, encoding: TextEncoding::Utf8, auto_vacuum: AutoVacuum::Off };
pager.begin_write(WriteIntent::Reserved).unwrap();
pager.create_database(&database).unwrap();
pager.commit().unwrap();
pager.end_read().unwrap();

let page = add_page(&mut pager, b"hello").unwrap();
pager.begin_read().unwrap();
assert_eq!(pager.read(page).unwrap()[..5], *b"hello");
```

With `Arc::new(LinuxVfs)` in place of the memory, the same code works on a file of Linux.

## API

- `Pager`, one open database. `Pager::open(vfs: SharedVfs, path, options: PagerOptions)` looks at no content yet. It
  holds an open file, so it has no comparison and no `Debug`. Dropping it rolls back what is open.
  - Transactions: `begin_read`, `begin_write(WriteIntent)`, `commit`, `rollback`, `end_read`, and `transaction`, which
    gives the `TransactionState`. A commit or a rollback goes on with the transaction that reads, until `end_read`.
  - Savepoints: `open_savepoint` gives the index, `release_savepoint(index)`, `rollback_to_savepoint(index)`, and
    `savepoint_count`.
  - Pages: `read(page) -> Result<PageImage, PagerError>`, `write(page) -> Result<&mut [u8], PagerError>`, `append_page`,
    `truncate_image(last_page)`, `page_count`, and `geometry`.
  - The database header: `create_database(&NewDatabase)`, `header`, and `update_header(change)` for the fields that
    belong to the layers above. The pager keeps the change counter and the page count.
  - `settings`, and `change_settings(change)`, whose journal mode and `synchronous` hold from the next write
    transaction on.
- `PagerOptions { access, settings }` and `PagerSettings { journal_mode, synchronous, cache_limit,
  busy_timeout_milliseconds }`, whose `Default` is what SQLite starts with.
- `JournalMode`: `Delete`, `Truncate`, `Persist`, `Memory`, `Off`. `Synchronous`: `Off`, `Normal`, `Full`, `Extra`.
- `WriteIntent`: `Reserved` lets others read until the commit, `Exclusive` keeps them out.
- `PagerError`, with `Display`. After `Busy` a call can be tried again. After `Vfs` in a transaction that writes, only a
  rollback goes on.
- `PageImage` is `Arc<Vec<u8>>`, so a page that was read stays as it was when the page changes.

Every public type but `Pager` has the lawful `Eq`, `Ord`, and `Hash`.

## Assumptions and limits

- A database in WAL mode is `PagerError::WalMode`, also one with a log beside it that has content. One that only a newer
  SQLite may write can be read.
- A transaction over several attached databases, with its super-journal, cannot be written. The journal of one that a
  program with the C library left is recovered as SQLite does it, but its super-journal is not deleted. A super-journal
  whose name is not UTF-8 is `PagerError::UnknownSuperJournal`, and the journal stays. One the user may not read counts
  as there, also where it is empty.
- A database whose path leads to another file or to none by now is `PagerError::DatabaseMoved`: at the first change with
  a journal on disk, and in every journal mode and also for a read before a journal or a log at the path is played back
  or deleted, since that may be of another database.
- `JournalMode::Off` has no way back once the file changed, and `JournalMode::Memory` none after a crash. With both, the
  first change deletes a journal that another program left beside the database.
- A sync that fails after the journal has ended makes `commit` an error although the file has every change, and the
  rollback after it is `PagerError::RollbackLost`.
- The cache holds `cache_limit` pages, but grows past it while the pages are changed and another program reads, because
  no page goes into the file before that program is done. It is counted in pages, not in bytes.
- The first 64 KiB of the pages that savepoints need stay in memory, and more go to a temporary file. With
  `JournalMode::Memory` all of them stay in memory.
- The page of the lock bytes, the one with the offset 2^30, is `PagerError::NoSuchPage`, and `append_page` passes over
  it.
- A write of a page is assumed to leave its neighbours whole on a power loss, as `sector_size` of `sqlite_vfs` says.
  Where a sector is larger than a page, the neighbours are not journaled.
- A pager is for one thread at a time. Two pagers on one file lock each other out, also in one process.

## License

Apache License 2.0, see [LICENSE](LICENSE).
