# Changelog

What changed for a user of `rattlebell__sqlite_wal` in each release, the newest first.

## 0.3.0

### Breaking changes

- build on `rattlebell__sqlite_format` 0.3.0 (#137, #143, #162)
  - The `PageNumber` of a page is that of this version. A program that names `rattlebell__sqlite_format` itself raises it
    along, and changes nothing else for this package.

### Features

- prove that a power loss keeps each commit that a sync covers (#147)
  - Its proof rests on what `rattlebell__sqlite_vfs` 0.2.1 states of a file, so the package takes no older one.
- prove that the writes of the hash slots mislead no reader (#146)
- prove where the index holds a frame, and that a lookup finds it (#145)
- prove what the header, the marks, and the counts of the index say (#144)
- prove that a checkpoint copies the last frame of each page (#140)
- prove that a recovery keeps the committed prefix (#134)
- prove that a reader gets the last frame of a page (#133)
- prove that the checksum of a log is that of the format (#122)

### Fixes

- tell a damaged index from one that others keep busy (#144)
  - A header of the index with a right checksum, but with a wrong value where the format has a fixed one, is
    `WalFault::DamagedIndex`. Each transaction beside another connection gave up on it with `WalError::Protocol`, as if
    it only had to try again.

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
