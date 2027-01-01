# Changelog

What changed for a user of `rattlebell__sqlite_pager` in each release, the newest first.

## 0.3.0

### Breaking changes

- build on `rattlebell__sqlite_format` 0.3.0 and `rattlebell__sqlite_wal` 0.3.0 (#137, #143, #162)
  - Types such as `NewDatabase`, `PageGeometry`, and `CheckpointMode` are those of these versions. A program that names
    one of the two packages itself raises it along, and changes nothing else for this package.

### Features

- prove that a power loss leaves the old or the new database (#149)
  - The work of SuarezPM. It holds for a journal that is deleted or overwritten, at `Synchronous::Full` and
    `Synchronous::Extra`, and not at `Synchronous::Normal`, where a power loss can damage a database in SQLite too. "What
    is proven" of the README names what it rests on.
  - Its proof rests on what `rattlebell__sqlite_vfs` 0.2.1 states of a file, so the package takes no older one.

### Fixes

- tell a damaged index of a log from one that others keep busy (#144)
  - It is `PagerError::Log` with `WalFault::DamagedIndex`, where each transaction beside another connection was
    `PagerError::Protocol`.

## 0.2.0

### Breaking changes

- let readers go on while a writer commits (#83)
  - A database in WAL mode does not belong to one pager any more. Others read and write it meanwhile, unless
    `PagerSettings::keeps_lock` is on, and the index of its log is the file `-shm` beside it.
  - `PagerError` has the new variants `Recovering`, `Stale`, and `Protocol`. `Stale` answers `Pager::begin_write` in a
    transaction that reads, where another one committed since that began: end it and begin again.
  - `Pager::convert_to` out of WAL mode is `PagerError::Busy` at once while another one has the database open in that
    mode, also without a transaction. On a pager that only reads it is `PagerError::ReadOnly` for each mode.
  - A pager that only reads is no `PagerError::WalNeedsWrite` any more where it may write the files of the log, or where
    somebody who may has prepared them.
  - The drop of a pager leaves the log where another one still has it.
- share the log between connections (#79)
  - `WalFault` has the new variant `DamagedIndex`.
  - The automatic checkpoint of `PagerSettings::auto_checkpoint_frames` runs at the end of the transaction that
    committed, in `end_read`, and no more within `commit`.
- build on `rattlebell__sqlite_vfs` 0.2.0 and `rattlebell__sqlite_wal` 0.2.0 (#52)
  - `Pager::open` takes a `SharedVfs` of this version.
- exchange all pages, and tell what a connection asks of them (#59)
  - `PagerSettings::busy_timeout_milliseconds` is gone. In its place `Pager::set_waiting` takes a `Waiting`, whose
    `Patience::Timeout` is that number.
  - `PagerSettings` has the new fields `max_page_count` and `keeps_lock`. Their defaults keep what it did.
  - `PagerError` has the new variants `Interrupted`, `WalNeedsPath`, and `SavepointOpen`.
- bound the cache by bytes (#66)
  - `PagerSettings::cache_limit` is a `CacheLimit`. `CacheLimit::Pages` is the number that it was before.
- set what a PRAGMA sets of a cache and a journal (#74)
  - `PagerSettings` has the new fields `spill_limit` and `journal_size_limit`. Their defaults keep what it did.
- leave the encoding open until the first table (#81)
  - `Pager::create_database` writes no encoding any more. `Pager::update_header` has the header name one, or none, by
    the new `CallerFields::encoding`. The copy of an empty database by `PageCopy` names none either.
- tell a log that needs write access from a missing file (#92)
  - `PagerError::WalNeedsWrite` holds a `WalObstacle`. It is also the error where the user may not open or create the
    log or its index, which was `PagerError::Vfs`, and has the failure of the open inside.
- tell a journal that needs write access from other failures (#92)
  - `PagerError` has the new variant `JournalNeedsWrite` for the first change of a transaction where there is no journal
    and the user may not create one, which was `PagerError::Vfs`. It has the failure of the open inside.
  - Outside of WAL mode a journal or a log that the user may not read is in the way only where its content counts. An
    empty one, or one beside an empty database, was `PagerError::Vfs`. A journal that may have to be played back is
    `PagerError::RecoveryNeedsWrite` for a pager that only reads.
- let the counters grow without breaking a program (#100)
  - `CacheCounters` and `CopyProgress` are `#[non_exhaustive]`, so a pattern of one ends with `..`. `CacheCounters`
    still has its `Default`, and a `CopyProgress` comes from a copy alone.

### Features

- let readers go on while a writer commits (#83)
  - Any number of pagers and of programs with the C library use a database in WAL mode at the same time. Each
    transaction reads what was committed at its begin.
  - A pager of `OpenMode::ReadOnly` reads a database in WAL mode.
  - `Pager::checkpoint` waits for the transactions of others by the `Waiting` of the pager in the modes above
    `CheckpointMode::Passive`.
  - `PagerError::is_busy` tells whether a transaction that begins anew may succeed.
- exchange all pages, and tell what a connection asks of them (#59)
  - `PageCopy` puts all pages of one database in place of those of another one, in steps, for VACUUM and an online
    backup. Until the commit a rollback or a crash leaves the old database.
  - `Pager::open_temporary` gives an empty database over a file that no path names and that goes with the pager.
  - `Patience::Handler` waits for a lock by a closure of the caller, and a flag that any thread may set ends a wait with
    `PagerError::Interrupted`.
  - `max_page_count` limits how far a database grows, and with `keeps_lock` the locks stay between two transactions.
  - `Pager::data_version`, `counters`, and `log_frame_count` tell whether somebody else changed the database, what the
    cache found, read, wrote, and holds, and how many frames the log has.
- bound the cache by bytes (#66)
  - `CacheLimit::Bytes` allows as many pages as the bytes have room for, by the page size that the database has.
- share one wait for locks among several transactions (#66)
  - `LockBudget` gives a `Patience::Handler` the pauses of `Patience::Timeout`, out of one time for all of them.
- keep a large journal of a temporary database in a temporary file (#71)
  - The journal of `Pager::open_temporary` and the pages its savepoints need leave memory past 64 KiB each, for files of
    `Vfs::open_temporary`, so that the memory of a transaction stays bounded and the file system sees all it takes.
- compare and copy a budget for locks (#71)
  - `LockBudget` has `Debug`, `Clone`, and the lawful `Eq`, `Ord`, and `Hash`.
- set what a PRAGMA sets of a cache and a journal (#74)
  - `PagerSettings::spill_limit` says from how many pages on changed ones go into the file before the commit, or that
    none does, and `journal_size_limit` how long a journal stays that `JournalMode::Persist` leaves behind.
  - `Pager::release_cache` gives the memory of the unchanged pages back, and `Pager::has_changes` tells whether the open
    transaction has changed a page. Until it has, `Pager::change_settings` changes its journal mode, its `synchronous`,
    and its `auto_checkpoint_frames` too.
  - `Pager::last_geometry` tells the size of the pages outside of a transaction, without a look at the file.
- add up the counters of several caches (#76)
  - `CacheCounters` has `+=`, for a connection that tells of all its databases together.
- open a database that begins as bytes (#77)
  - `Pager::open_image` opens it over a file that no path names, out of WAL mode where its header names that.
- give up a lock that was kept without another transaction (#99)
  - `Pager::release_lock` does it once `PagerSettings::keeps_lock` is off. It reads nothing and waits for nobody.

## 0.1.0

### Features

- add the package rattlebell__sqlite_pager (#4)
