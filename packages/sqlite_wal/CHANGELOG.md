# Changelog

What changed for a user of `rattlebell__sqlite_wal` in each release, the newest first.

## 0.2.0

### Breaking changes

- share the log between connections (#76)
  - `WalFault` has the new variant `DamagedIndex`.
- build on `rattlebell__sqlite_vfs` 0.2.0 (#52)
  - `Wal::open` takes a `SharedVfs` of this version.
- tell how far a checkpoint is without one (#74)
  - `CheckpointMode` has the new variant `Noop`.

### Features

- tell how far a checkpoint is without one (#74)
  - `Wal::checkpoint` with `CheckpointMode::Noop` copies nothing and answers the frames of the log and those that the
    database has, as `PRAGMA wal_checkpoint(NOOP)` does.

## 0.1.0

### Features

- add the package rattlebell__sqlite_wal (#7)
