# Changelog

What changed for a user of `rattlebell__sqlite` in each release, the newest first.

## 0.1.0

### Features

- add the package rattlebell__sqlite (#66)
- carry out every PRAGMA, and bound what a hardened connection takes (#74)
  - Every PRAGMA of the default build of SQLite answers and acts, `journal_mode` into WAL mode and out of it among them.
  - `Settings` has a field for each of them that a program can want from the start, such as `locking_mode`,
    `max_page_count`, `secure_delete`, and `temporary_storage`. `Settings::journal_mode` changes the file as the PRAGMA
    does, also into WAL mode, which was `ErrorKind::Unsupported`.
  - `Settings::hardened()` and `Connection::harden()` look through a file before the first statement that uses it, and
    bound the instructions of a statement and the bytes of the temporary files. `Settings::checks_database`,
    `Limits::run_instructions`, and `Limits::temporary_bytes` are these three.
  - `Flag` has the new variants `QueryOnly`, `CountChanges`, `ReadUncommitted`, `CellSizeCheck`, `FullSync`,
    `CheckpointFullSync`, and `EmptyResultCallbacks`.
- carry out ATTACH, DETACH, and VACUUM (#74)
  - All three were `ErrorKind::Unsupported`. `VACUUM` gives a database the page size and the auto-vacuum mode that a
    PRAGMA asked for before, and `VACUUM INTO` writes a copy.
  - So a statement can open, create, and write other files now. `Limits::attached` says how many databases it may
    attach, 10 by default, and is 0 with `Settings::hardened()` and behind `Connection::harden()`, where neither ATTACH
    nor `VACUUM INTO` reaches a file.
  - `Flag::AttachCreate` and `Flag::AttachWrite` are on by default. Without them ATTACH creates and writes no file.
  - `Settings::attaches_uris` takes a URI behind ATTACH and `VACUUM INTO`, which is a path without it.
- let a program add functions, collations, and modules, and bound statements by an authorizer (#NN)
  - `Connection::add_function` takes a function of a row, of a group, or of a window, `add_collation` an order of texts,
    and `add_module` a module of virtual tables. `remove_function`, `remove_collation`, and `remove_module` take them
    out again. They get and give UTF-8, whatever the encoding of the database is.
  - `Connection::set_authorizer` has a closure asked for each access of a statement as it is prepared.
  - The types that these name are exported, such as `FunctionDefinition`, `Module`, `HostStatement`, and `Access`.
- read and write a large value in parts (#NN)
  - `Connection::open_blob` opens a text or a blob of a row as a `Blob`, which has `length`, `read_at`, `write_at`,
    `move_to`, and `close`, and is `Read`, `Write`, and `Seek`. `BlobPlace` names the value, and `BlobAccess` says
    whether it is written.
  - `ErrorKind::Aborted` stands for a blob whose row was changed too, so its text says that another statement took away
    what it was using.
