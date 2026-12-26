# @rattlebell/sqlite_wal

The write-ahead log under the port of [SQLite](https://sqlite.org) to Rattle: a file beside the database that takes the
pages of each transaction, so that the database file itself changes only at a checkpoint. It reads and writes the
[format of SQLite](https://sqlite.org/walformat.html), recovers what a crash left, and gives each transaction the
database as it was when the transaction began. A single process uses the log at a time. Every fault is an `Err`, never a
panic, and no error holds a path or content.

Most callers want `rattlebell__sqlite_pager`, which drives this package for a database in WAL mode.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet.

## Example

```rust
use std::sync::Arc;

use rattlebell__sqlite_format::{PageGeometry, PageNumber, PageSize};
use rattlebell__sqlite_vfs::{MemoryVfs, OpenMode, SharedVfs};
use rattlebell__sqlite_wal::{CheckpointMode, Wal, WalSync};

let vfs: SharedVfs = Arc::new(MemoryVfs::new(1, 0));
// The one who opens the log holds the exclusive lock on this file by now.
let mut database = vfs.open("/notes", OpenMode::ReadWriteCreate).unwrap();
let mut wal = Wal::open(vfs.clone(), "/notes-wal", "/notes").unwrap();

let geometry = PageGeometry::new(PageSize::new(512).unwrap(), 0).unwrap();
let page = PageNumber::new(1).unwrap();
let mut writer = wal.begin_read();
let reader = wal.begin_read();
wal.begin_write(&mut writer, &mut database, geometry, WalSync::Commits).unwrap();
wal.commit(&mut writer, &[(page, &[7; 512])], page).unwrap();

// Each transaction sees the last commit before its begin, and its own.
assert_eq!(wal.read_page(&writer, page).unwrap(), Some(vec![7; 512]));
assert_eq!(wal.read_page(&reader, page).unwrap(), None);
wal.end(writer).unwrap();
wal.end(reader).unwrap();

let outcome = wal.checkpoint(&mut database, CheckpointMode::Truncate, WalSync::Commits).unwrap();
assert!(!outcome.is_busy);
assert_eq!(database.size(), Ok(512));
wal.close(&mut database, WalSync::Commits).unwrap();
```

With `Arc::new(LinuxVfs)` in place of the memory, the same code works on files of Linux.

## API

- `Wal`, the open log of one database. `Wal::open(vfs: SharedVfs, path, database_path)` recovers what is there or
  creates an empty file. It holds an open file, so it has no comparison and no `Debug`. Dropping it leaves the file as a
  crash would, which loses no commit; `close(database, sync)` copies everything into the database file and deletes the
  log.
  - Reading: `begin_read` gives a `WalTransaction`, which sees the last commit until `end(transaction)`.
    `read_page(&transaction, page) -> Result<Option<Vec<u8>>, WalError>` gives `None` where the database file has the
    page. `last_page(&transaction, database_size) -> Result<Option<PageNumber>, WalError>` gives the last page of the
    database, or `None` where the size of its file counts, which has `database_size` bytes.
  - Writing: `begin_write(&mut transaction, database, geometry, sync)`, then `append` for pages before the commit, which
    the transaction may write again, and `commit(&mut transaction, pages, last_page)` or `roll_back(&mut transaction)`.
    The transaction reads on after both.
  - Checkpoints: `checkpoint(database, mode, sync)` gives a `CheckpointOutcome { is_busy, frame_count, backfilled }`.
  - `frame_count` and `page_size` tell of the committed frames.
- `WalSync`: `Never`, `Checkpoints`, `Commits`, which are `PRAGMA synchronous` `OFF`, `NORMAL`, and `FULL` with `EXTRA`.
- `CheckpointMode`: `Passive`, `Full`, `Restart`, `Truncate`, and `Noop`, which copies nothing, as `PRAGMA
  wal_checkpoint` names them.
- `WalError`, with `Display`: `Vfs`, `Busy`, `Stale`, `NotWriting`, and `Fault(WalFault)`.
- `WalFault`: `UnknownVersion`, `PageSize`, `PageCount`, `TooManyFrames`, `DamagedIndex`.

Every public type but `Wal` has the lawful `Eq`, `Ord`, and `Hash`. A `WalTransaction` cannot be cloned, since it ends
once.

## Assumptions and limits

- **One process, one `Wal`.** SQLite finds the frame of a page through an index in shared memory. Here that index is in
  the memory of the `Wal`, which is what SQLite does under `PRAGMA locking_mode = EXCLUSIVE`. So the caller takes the
  exclusive lock on the database file before `open`, keeps it until after `close` or the drop, and thereby keeps out
  every program with the C library. This package takes no lock itself.
- **Several connections in one process** can share a log: they share one `Wal` behind one lock, such as a mutex, one of
  them or a common owner holds the exclusive lock on the file, and each has a `WalTransaction` of its own. Readers do
  not wait for the writer. `Busy` tells the second one that wants to write to wait, and `Stale` tells a transaction that
  began before the last commit to begin again before it writes. No package here does so yet.
- **What a crash leaves.** A commit counts once its last frame is in the file whole. A torn frame, a wrong checksum, and
  a frame of an older log end the log there, as in SQLite. A crash of the program loses no commit. A power loss loses
  none with `WalSync::Commits`; with `Checkpoints` it may take back the newest ones, each as a whole; with `Never` it
  may damage the database.
- **The level may change from one call to the next.** The first `begin_write`, `checkpoint`, or `close` above `Never`,
  also behind an `open`, makes the log and then the database file durable. So from its `Ok` on, no power loss takes back
  or damages what was written before it, whatever level wrote that, until something is written with `Never` again.
- **A write that failed ends the writing.** The log may then hold a part of a page, which a commit would make valid. So
  once an `append` failed to write a page, `append` and `commit` answer `NotWriting` until `roll_back` or `end`, as
  after a `commit` that failed.
- **A commit that failed can be undone.** `roll_back` cuts its frames out of the file, where SQLite leaves them, because
  a crash would else bring back a transaction the caller was told is undone. Where that fails too, drop the `Wal`: the
  next `open` tells whether the commit counts.
- **What a crash took back stays gone.** Before the first frame after an `open`, the file is cut behind the last commit.
  SQLite leaves what is there, and a transaction that writes the same bytes as the first lost frame then makes the lost
  ones behind it valid again.
- **`close` makes the deletion of the log durable**, unless `sync` is `Never`. SQLite does not. An old log that comes
  back after a power loss would be played over newer pages.
- No savepoints: the caller keeps the older images and appends them again. A page a transaction wrote twice is in the
  log once.
- The automatic checkpoint is up to the caller, who knows when a commit is over: `frame_count` against 1000 is the rule
  of SQLite.
- The index takes a few dozen bytes of memory for each frame, so the size of the file bounds it.
- A log that gives the database many more pages than the file and the log hold is `WalFault::PageCount` at the
  checkpoint, as in SQLite, and also at `last_page`, before a caller takes the number as a bound for its memory.
- A write of a frame is assumed to leave its neighbours whole on a power loss, as the README of `sqlite_vfs` says.

## License

Apache License 2.0, see [LICENSE](LICENSE).
