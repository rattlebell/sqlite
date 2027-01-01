# @rattlebell/sqlite_pager

The pager under the port of [SQLite](https://sqlite.org) to Rattle: a database file as numbered pages, read through a
cache and changed in transactions with savepoints. It writes the rollback journal of SQLite, recovers from the one a
crash left, and takes the locks of SQLite, so a program with the C library can use the file at the same time. A database
in WAL mode goes through the write-ahead log of [`rattlebell__sqlite_wal`](../sqlite_wal/README.md), which all who use
the database share: they read on while one of them writes. What a page holds is up to the layers above, but for the
database header. Every fault is an `Err`, never a panic, and no error holds a path or content.

## What is proven

`bell check` proves these claims in the words of `specs/` and of what
[`sqlite_vfs`](../sqlite_vfs/README.md#words-for-a-crash) says that a power loss leaves of a file. The contracts in
`src/core/journal_format.rt` and `src/core/sync_plan.rt` state those on functions, and `lemmas/Laws.antt` lists the
others:

- **A power loss at any moment of a commit leaves the database before it or the one after it**, with a rollback journal
  that is deleted or whose header is overwritten with zeros, at `Synchronous::Full` and `Synchronous::Extra`. That holds
  before the first step of the commit, after the last one, and between any two, for the steps in the order of
  `SyncPlan`, down to the bytes of the journal, and whatever an older transaction left in its file.
- A power loss while the next open plays the journal back does no harm either, however often that happens: the playback
  after it brings the old database back.
- Once the last step is done, a power loss does not take the commit back: at `Extra` with `JournalMode::Delete`, and at
  both levels with `JournalMode::Persist`.
- The journal is read as it was written. A header, a record, and the count of the records have the bytes that
  `specs/JournalFormat.antt` states, and the walk through a journal finds the records in it, up to the first header or
  record that is cut off or not valid. The page count of the header is lowered only where no power loss explains it.
- The functions of `src/journal.rt` that write the journal make the writes and syncs of that commit, with their bytes
  and places and in the order of the plan: the header, a record, the seal, and the end, each over any `TracedFile` of
  `sqlite_vfs`. What they do one after the other is what the steps above do to the file of the journal.
- With `Synchronous::Normal` the first claim is false. `lemmas/Normal.antt` has a commit of one page and a power loss
  after which the playback writes a byte into the database that was never there, since the checksum of a record sees
  every 200th byte alone. The same commit at `Full` is safe.

The first claims rest on these assumptions:

- A file system leaves of a file what `LeftByPowerLoss` says, with one exception: no journal starts with the magic of a
  header unless its first sector took the write of it. Else the bytes that a file system shows behind the end of what
  arrived could be a whole journal. That need not be chance: a file system that gives a new file its blocks before the
  data has arrived may show what they held, such as the journal of an older transaction that was deleted.
- Each page of the old database is in the journal before the commit writes it or cuts it off. So a commit that cuts off
  the page of the lock bytes, which has no record, is not covered.
- The journal began with no magic, as the end of each transaction leaves it, and has one section. A transaction that
  writes pages before its commit, for want of room in the cache, can have more.
- The size of the old database is a multiple of its page size, and the commit leaves some page.

Not proven, only tested:

- That a transaction calls these functions in that order, with the pages and places that the first claims speak of, and
  that the seal finds the header of an older journal where there is one, since a read has no contract on its bytes.
- The order between the journal, the database, and the folder, since each file has a trace of its own, and the writes of
  `src/journal_commit.rt` and `src/recovery.rt` into the database. The tests compare the writes and syncs of a commit
  with the plan in every mode and at every level.
- `JournalMode::Persist` with a `journal_size_limit`. Once the header is overwritten, and synced where the level asks
  for it, `sync_erased_journal` cuts a longer journal to the limit, and the steps of the proof do not have that cut.
- `JournalMode::Truncate`. In the words for a crash, a cut can take the end of a journal and leave its header, and then
  only the checksums tell.
- A journal that names a super-journal, savepoints, the cache, the locks, and WAL mode, of which
  [`sqlite_wal`](../sqlite_wal/README.md) proves a part.
- That no function here panics, but for those that `core/journal_format.rt` marks as `#[total]`. Every function of the
  API is partial, so a `#[total]` caller cannot call it yet.

That `specs/JournalFormat.antt` and `specs/SyncPlan.antt` say what `pager.c` does is for a reader to compare.

## Example

```rust
use std::sync::Arc;

use rattlebell__sqlite_format::{NewDatabase, PageNumber};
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

pager.begin_write(WriteIntent::Reserved).unwrap();
pager.create_database(&NewDatabase::default()).unwrap();
pager.commit().unwrap();
pager.end_read().unwrap();

let page = add_page(&mut pager, b"hello").unwrap();
pager.begin_read().unwrap();
assert_eq!(pager.read(page).unwrap()[..5], *b"hello");
```

With `Arc::new(LinuxVfs)` in place of the memory, the same code works on a file of Linux.

## API

- `Pager`, one open database. `Pager::open(vfs: SharedVfs, path, options: PagerOptions)` looks at no content yet. It
  holds an open file, so it has no comparison and no `Debug`. Dropping it rolls back what is open. In WAL mode the last
  pager or program that lets go of the database also copies the log into it, and deletes the log with its index.
  - `Pager::open_temporary(vfs, settings: PagerSettings)` gives an empty database over `Vfs::open_temporary`, a file
    that no path names and that goes with the pager.
  - `Pager::open_image(vfs, image: &[u8], settings)` gives a database over such a file that begins as the bytes of a
    database file. One in WAL mode has a rollback journal here.
  - Transactions: `begin_read`, `begin_write(WriteIntent)`, `commit`, `rollback`, `end_read`, and `transaction`, which
    gives the `TransactionState`. A commit or a rollback goes on with the transaction that reads, until `end_read`.
  - Savepoints: `open_savepoint` gives the index, `release_savepoint(index)`, `rollback_to_savepoint(index)`, and
    `savepoint_count`.
  - Pages: `read(page) -> Result<PageImage, PagerError>`, `write(page) -> Result<&mut [u8], PagerError>`, `append_page`,
    `truncate_image(last_page)`, `page_count`, and `geometry`. `last_geometry` tells the size of the pages outside of a
    transaction too, as the last one left it.
  - The database header: `create_database(&NewDatabase)`, `header`, and `update_header(change)` for the fields that
    belong to the layers above, the encoding among them, which a new database leaves open. The pager keeps the change
    counter and the page count.
  - WAL mode: `convert_to(FormatVersion)` puts the database into it with `WriteAheadLog`, or back with
    `RollbackJournal`, for which nobody else may have it open. `checkpoint(CheckpointMode) ->
    Result<Option<CheckpointOutcome>, PagerError>` copies the log into the database, as far as the transactions of
    others let it, with `None` for a database that is not in WAL mode. Both need that no transaction is open.
  - `settings`, and `change_settings(change)`, whose journal mode, `synchronous`, and `auto_checkpoint_frames` hold from
    the next write transaction on where the open one has changed a page.
  - `set_waiting(Waiting)`: how each later call waits for the lock of another program. A new pager does not wait.
  - `release_lock` gives up what `keeps_lock` left locked once that is off, without a transaction and without a wait.
  - What a connection asks beside the pages: `data_version() -> u32`, the number of `PRAGMA data_version`, which changes
    once a transaction finds a change of somebody else, `counters() -> CacheCounters`,
    `log_frame_count() -> Option<u32>`, the committed frames of the open log, and `has_changes() -> bool`, whether the
    open transaction has changed a page. `release_cache` gives the memory of every page back that the file has as it is.
- `PageCopy`, the exchange of all pages of one database for those of another one, for VACUUM and an online backup.
  `step(&mut self, source: &mut Pager, target: &mut Pager, pages) -> Result<CopyProgress, PagerError>` copies the next
  `pages` pages. It begins the write transaction of the target where none is open, and the caller ends it: with
  `commit` once `CopyProgress::is_done`, or at any time with `rollback`, which brings the old database back.
  `CopyProgress { pages_left, page_count }` counts in pages of the source.
- `PagerOptions { access, settings }` and `PagerSettings { journal_mode, synchronous, cache_limit, spill_limit,
  auto_checkpoint_frames, max_page_count, keeps_lock, journal_size_limit }`, whose `Default` is what SQLite starts with.
  Past `max_page_count` a new page is `PagerError::Full`. `keeps_lock` is `PRAGMA locking_mode = EXCLUSIVE`.
  `cache_limit` is a `CacheLimit`, either a number of `Pages` or the `Bytes` that they may take, for whoever does not
  know how large the pages of a database are before it opens it. Past `spill_limit` too, a full cache writes changed
  pages before the commit, and with `None` it grows. `journal_size_limit` is how many bytes stay of a journal that
  `JournalMode::Persist` leaves behind.
- `Waiting { patience, interrupt }`: `Patience::Timeout(milliseconds)` sleeps between the tries by the clock of the file
  system, a little longer each time. `Patience::Handler(closure)` gets how often the call asked it before and answers
  whether to try again, as the callback of `sqlite3_busy_handler`, and does the waiting itself. `interrupt` is a flag
  any thread may set. Each wait asks it before the patience, and one it ends is `PagerError::Interrupted`.
- `LockBudget`, for a `Patience::Handler` that shares one wait among several transactions: `new(milliseconds)`, and
  `take_pause(tries) -> Option<u64>`, the milliseconds to sleep before the next try, or `None` once the time is used up.
  The pauses are those of `Patience::Timeout`.
- `CacheCounters { pages_found, pages_read, pages_written, pages_spilled, pages_held }`: the first four count from the
  open on, as hit, miss, write, and spill of `sqlite3_db_status` do. The spilled pages are those of the written ones
  that went out before the commit, for want of room in the cache. `+=` adds those of another pager.
- `JournalMode`: `Delete`, `Truncate`, `Persist`, `Memory`, `Off`. `Synchronous`: `Off`, `Normal`, `Full`, `Extra`.
- `WriteIntent`: `Reserved` lets others read until the commit, `Exclusive` keeps them out. In WAL mode both let them read
  all along.
- `CheckpointMode`, `CheckpointOutcome`, and `WalFault` are those of `rattlebell__sqlite_wal`.
- `PagerError`, with `Display`. After `Busy`, `Interrupted`, or `Protocol` a call can be tried again. After
  `Vfs` or `Log` in a transaction that writes, only a rollback goes on. Three come of others in WAL mode: `Recovering`
  where one recovers the log for longer than the wait, `Stale` where one committed since the transaction that reads
  began, which then cannot write, and `Protocol` where they left no moment in many tries to begin, or to begin to write,
  which leaves a transaction that reads as it was. No change meets one of the three. `is_busy` tells whether a
  transaction that begins anew may succeed, which holds for `Busy`, `Recovering`, and `Stale`.
- `PageImage` is `Arc<Vec<u8>>`, so a page that was read stays as it was when the page changes.

Every public type has the lawful `Eq`, `Ord`, and `Hash`, but for `Pager` and for `Patience` and `Waiting`, which may
hold a closure and have neither a comparison nor a `Debug`.

## Assumptions and limits

- **In WAL mode one writes at a time, and all others read on.** Pagers and programs with the C library share the log
  through its index, the file `-shm` beside the database. A transaction reads what was committed at its begin until it
  ends. One that would write after another one committed is `PagerError::Stale`: end it and begin again.
- **A long transaction that reads lets the log grow.** No checkpoint copies a commit that came after its begin, and the
  log starts anew only once nobody reads from it.
- **From its first transaction on, a pager keeps a shared lock on a database in WAL mode**, until it is dropped. So
  nobody can take the database out of WAL mode meanwhile, and `convert_to` answers `PagerError::Busy` at once where
  another one has it.
- A pager that only reads can use WAL mode. Where it may write the files of the log, it creates them and recovers the
  log as any other. Where it may not, it needs that both are there, and is `PagerError::WalNeedsWrite` otherwise. The
  `WalObstacle` inside says why: `MissingLog` where there is no log to open, `RefusedFile` where the log or its index
  cannot be opened, each with the failure of that, and `UnfinishedIndex` where somebody has begun the index, but not
  finished it. It copies nothing and deletes nothing, so the log stays behind it.
- A pager that writes is `PagerError::WalNeedsWrite` too where it may write the database, but not have the files of its
  log. A fault of the device there is `PagerError::Vfs` for both.
- A log with content opens WAL mode whatever the header of the database says, as in SQLite. One beside an empty database
  is deleted before the first page is written.
- What lies beside a database with a rollback journal counts by its size, also where the user may not read it: an empty
  journal or log is as good as none. A journal with content that cannot be opened counts as one a crash left, as in
  SQLite. A pager that only reads is `PagerError::RecoveryNeedsWrite` over it, and one that writes gets the failure of
  the open and leaves both files as they are, since nobody can tell whether the transaction of that journal finished.
- The first change with a journal on disk is `PagerError::JournalNeedsWrite`, with the failure of the open inside, where
  there is no journal and the user may not create one. A journal that is there and that the user may not write is
  `PagerError::Vfs`.
- When the log opens, the end of a journal whose file is still there is made durable, or, where `Synchronous` is `Off`
  then, before the first write or checkpoint at a higher level. Nothing else touches that file in WAL mode, and a
  journal that a power loss brought back would be played over the newer pages of a checkpoint. So a pager that writes
  needs the right to read that file, also an empty one, and is `PagerError::Vfs` without it. SQLite does not look at it.
- `Synchronous` may change from one transaction in WAL mode to the next. Before the first write or checkpoint above
  `Off`, after the open of the log and again after each step at `Off`, `rattlebell__sqlite_wal` makes the log and the
  database file durable.
- A log that gives the database many more pages than the file and the log hold is `PagerError::Log` with
  `WalFault::PageCount` at the begin. No begin that fails leaves the log open, so nothing copies it into the database.
- An empty database has no header to hold its mode, so `convert_to` answers `PagerError::Empty`: create it first.
- In WAL mode a commit writes page 1, and counts in it, only where the transaction changed page 1 or the page count.
- The automatic checkpoint comes at the end of the transaction whose commit made it due, so one that reads on after its
  commits lets the log grow. The drop of the last pager copies the log too. A fault of either is passed over: the log
  stays with every commit, and the next checkpoint or the next pager goes on from there. Where the last two are dropped
  at the same moment, each may take the other for one that stays, and then the log is left too, as in SQLite.
- With `Synchronous::Normal` a power loss may take back the newest commits in WAL mode, each as a whole, back to the
  last checkpoint. A change of the mode goes over the rollback journal with one sync for its records and their count, so
  there it relies on a device that writes in order, as every transaction over a journal does at that level.
- **A lock that stays can keep two programs from each other for good.** With `keeps_lock` the pager holds what its
  transactions took, a shared lock after a read and mostly the exclusive one after a change, until the setting is off
  and one more transaction ends or `release_lock` is called, or until the drop. A transaction that waited for the
  exclusive lock in vain leaves the reserved one, which lets others read. A begin that fails gives back what it took,
  but not what an earlier transaction left: two pagers that each keep a shared lock both read, and neither commits a
  change. The journal ends as its mode says, where SQLite only clears its header in this mode.
- With `keeps_lock` a database in WAL mode belongs to the pager alone. Its first transaction takes the exclusive lock,
  and the index of the log stays in memory, with no file `-shm`. A pager that has shared the log until then takes that
  lock with its next transaction that writes, and is `PagerError::Busy` while another one has the database. Once the
  setting is off, the end of the next transaction or `release_lock` lets others in. A pager that only reads cannot take
  the lock, and shares the log all the same.
- The limit of pages is raised to the pages the database has, at each begin and where it is set within a transaction,
  and stays there once the database shrinks. So `settings` tells the number that `PRAGMA max_page_count` answers.
- A database without a path has nothing beside its file and nothing that outlives a crash: every journal mode but `Off`
  counts as `Memory`, and every `synchronous` as `Off`. Of its journal the first 64 KiB stay in memory, and more go to
  a temporary file, as SQLite has it for its temporary databases. WAL mode is `PagerError::WalNeedsPath`.
- `data_version` also changes where nobody can tell whether the database did: once a log was opened or lost since the
  last transaction, because a commit there may leave the header as it was, and where a commit stands although it
  answered an error.
- A timeout is a sleep of at most 100 milliseconds between two tries, so an interrupt ends the wait no later than that.
  One that is set while no lock is in the way does nothing here, and nobody sets the flag back but the caller.
- A database that only a newer SQLite may write can be read.
- A transaction over several attached databases, with its super-journal, cannot be written. The journal of one that a
  program with the C library left is recovered as SQLite does it, but its super-journal is not deleted. A super-journal
  whose name is not UTF-8 is `PagerError::UnknownSuperJournal`, and the journal stays. An empty one counts as gone, and
  one with content as there, also where the user may not read it.
- A database whose path leads to another file or to none by now is `PagerError::DatabaseMoved`: at the first change with
  a journal on disk, and in every journal mode and also for a read before a journal or a log at the path is played back
  or deleted, since that may be of another database.
- `JournalMode::Off` has no way back once the file changed, and `JournalMode::Memory` none after a crash. With both, the
  first change deletes a journal that another program left beside the database. Neither syncs an end that was not synced
  where it happened: that of an earlier journal under `Delete` and `Truncate` at `Synchronous::Normal`, or that of a log
  at `Synchronous::Off`. As in SQLite, a power loss may then bring either back over the newer changes.
- A fault at the end of the journal, or in the sync behind it, makes `commit` an error although the file has every
  change. The rollback after it undoes them only where the journal still counts, and is `PagerError::RollbackLost` where
  it does not or nothing can tell. In WAL mode that error says the same of a commit that failed and cannot be cut out of
  the log. The next begin finds all of its changes or none.
- The cache holds what `cache_limit` allows, but grows past it while the pages are changed and another program reads,
  because no page goes into the file before that program is done.
- The first 64 KiB of the pages that savepoints need stay in memory, and more go to a temporary file. With
  `JournalMode::Memory` all of them stay in memory, but for those of a database without a path.
- The page of the lock bytes, the one with the offset 2^30, is `PagerError::NoSuchPage`, and `append_page` passes over
  it.
- A copy leaves the source free between two steps, so the source may change there: the next step then begins anew from
  page 1, as it does where the target changed or its transaction ended. A source that changes more often than a copy
  needs to finish keeps it from ever being done, unless a step takes all pages or the caller keeps a transaction open
  on the source. SQLite hands the changes of the same connection on to the copy instead.
- A copy reads what the source has not committed yet where that has a write transaction open. `sqlite3_backup_step`
  answers SQLITE_BUSY there.
- The target of a copy takes the page size of the source. Over the rollback journal its whole file goes into the journal
  first, in one step, so the journal needs as much room as the database. In WAL mode another page size is
  `PagerError::ReadOnly`, since the log has pages of one size.
- After a copy the header of the target has everything from the source but three things. The change counter and the
  schema cookie go on from those of the target, by which a program that uses it sees that its cache and its prepared
  statements are old, as `sqlite3_backup_step` has it. And the mode stays. An empty target gets a rollback journal, also
  where the source is in WAL mode.
- A copy of an empty source over a database with pages makes that one of a single page without a schema.
- `max_page_count` of the target holds for a copy too: a source with more pages is `PagerError::Full`.
- A write of a page is assumed to leave its neighbours whole on a power loss, as the README of `sqlite_vfs` says.
  Where a sector is larger than a page, the neighbours are not journaled.
- A pager is for one thread at a time. Two pagers on one file see each other as two programs do, also in one process.

## License

Apache License 2.0, see [LICENSE](LICENSE).
