# Changelog

What changed for a user of `rattlebell__sqlite_wal` in each release, the newest first.

## 0.2.0

### Breaking changes

- share the log between connections (#79)
  - A `Wal` is the log as one connection has it, beside others of the same process, of other processes, and of programs
    with the C library. `Wal::open` takes the place of its index, and the caller holds the shared lock on the database
    file. With `IndexPlace::Private` and the exclusive lock the log belongs to one connection, as before.
  - `Wal::open` looks at no content. The first `begin_read` recovers what a crash left, and answers its faults.
  - `WalTransaction` is gone, since a `Wal` has one transaction. `begin_read` begins it and tells whether somebody else
    changed the log, `end_read` in the place of `end` ends it, and every other call goes without it.
  - `begin_write` only takes the right to write, with the read mark that needs, and is all that others can refuse.
    `prepare_pages` behind it takes the database file, the geometry, and the level.
  - `Wal::checkpoint` takes a closure that waits for the transactions in its way, and is `WalError::Busy` within a
    transaction of its own.
  - `WalError` has the new variants `Recovering`, `Protocol`, `ReadOnly`, and `NeedsWrite`, and `NoTransaction` in the
    place of `NotWriting`. `WalFault` has the new variant `DamagedIndex`.
- build on `rattlebell__sqlite_vfs` 0.2.0 (#52)
  - `Wal::open` takes a `SharedVfs` of this version.
- tell how far a checkpoint is without one (#74)
  - `CheckpointMode` has the new variant `Noop`.
- open the log before its index (#92)
  - `Wal::open` takes an `IndexPlace` and opens the index itself, behind the log, as SQLite does: a refused log leaves no
    index behind. Its error is the `VfsError` of the file that could not be opened.

### Features

- tell how far a checkpoint is without one (#74)
  - `Wal::checkpoint` with `CheckpointMode::Noop` copies nothing and answers the frames of the log and those that the
    database has, as `PRAGMA wal_checkpoint(NOOP)` does.

## 0.1.0

### Features

- add the package rattlebell__sqlite_wal (#7)
