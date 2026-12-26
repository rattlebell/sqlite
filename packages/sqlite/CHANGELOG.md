# Changelog

What changed for a user of `rattlebell__sqlite` in each release, the newest first.

## 0.1.0

### Features

- add the package rattlebell__sqlite (#66)
- carry out every PRAGMA, and bound what a hardened connection takes (#70)
  - Every PRAGMA of the default build of SQLite answers and acts, `journal_mode` into WAL mode and out of it among them.
  - `Settings` has a field for each of them that a program can want from the start, such as `locking_mode`,
    `max_page_count`, `secure_delete`, and `temporary_storage`. `Settings::journal_mode` changes the file as the PRAGMA
    does, also into WAL mode, which was `ErrorKind::Unsupported`.
  - `Settings::hardened()` and `Connection::harden()` look through a file before the first statement that uses it, and
    bound the instructions of a statement and the bytes of the temporary files. `Settings::checks_database`,
    `Limits::run_instructions`, and `Limits::temporary_bytes` are these three.
  - `Flag` has the new variants `QueryOnly`, `CountChanges`, `ReadUncommitted`, `CellSizeCheck`, `FullSync`,
    `CheckpointFullSync`, and `EmptyResultCallbacks`.
- carry out ATTACH, DETACH, and VACUUM (#NN)
  - All three were `ErrorKind::Unsupported`. `VACUUM` gives a database the page size and the auto-vacuum mode that a
    PRAGMA asked for before, and `VACUUM INTO` writes a copy.
  - So a statement can open, create, and write other files now. `Limits::attached` says how many databases it may
    attach, 10 by default, and is 0 with `Settings::hardened()` and behind `Connection::harden()`, where neither ATTACH
    nor `VACUUM INTO` reaches a file.
  - `Flag::AttachCreate` and `Flag::AttachWrite` are on by default. Without them ATTACH creates and writes no file.
  - `Settings::attaches_uris` takes a URI behind ATTACH and `VACUUM INTO`, which is a path without it.
